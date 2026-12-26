import hashlib
import hmac as hmac_lib
import logging
import secrets
import time
import urllib.parse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.config import settings
from app.core.encryption import encrypt_token
from app.core.rate_limit import limiter
from app.core.security import get_current_user, resolve_authenticated_user
from app.db.session import get_db
from app.models.counselor_profile import CounselorProfile
from app.models.user import RoleEnum, User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/calendar", tags=["calendar"])

_OAUTH_STATE_TTL_SECONDS = 600
_OAUTH_NONCE_COOKIE = "oauth_state_nonce"


def _frontend_base_url() -> str:
    return settings.FRONTEND_URL.rstrip("/")


def _set_oauth_nonce_cookie(response: RedirectResponse, nonce: str) -> None:
    is_https = (
        settings.ENVIRONMENT == "production"
        or _frontend_base_url().startswith("https")
    )
    response.set_cookie(
        key=_OAUTH_NONCE_COOKIE,
        value=nonce,
        httponly=True,
        secure=is_https,
        samesite="lax",
        max_age=_OAUTH_STATE_TTL_SECONDS,
    )


def _clear_oauth_nonce_cookie(response: RedirectResponse) -> None:
    is_https = (
        settings.ENVIRONMENT == "production"
        or _frontend_base_url().startswith("https")
    )
    response.delete_cookie(
        key=_OAUTH_NONCE_COOKIE,
        httponly=True,
        secure=is_https,
        samesite="lax",
    )


def _sign_oauth_state(purpose: str, user_id: str) -> str:
    exp = int(time.time()) + _OAUTH_STATE_TTL_SECONDS
    nonce = secrets.token_hex(8)
    payload = f"{purpose}:{user_id}:{exp}:{nonce}"
    sig = hmac_lib.new(
        settings.JWT_SECRET.encode(), payload.encode(), hashlib.sha256
    ).hexdigest()
    return f"{sig}:{payload}"


def _verify_oauth_state_with_nonce(state: str, expected_purpose: str) -> tuple[str, str]:
    parts = state.split(":", 4)
    if len(parts) != 5:
        raise HTTPException(status_code=400, detail="Invalid OAuth state")
    received_sig, purpose, user_id, exp_str, nonce = parts
    payload = f"{purpose}:{user_id}:{exp_str}:{nonce}"
    expected_sig = hmac_lib.new(
        settings.JWT_SECRET.encode(), payload.encode(), hashlib.sha256
    ).hexdigest()
    if not hmac_lib.compare_digest(received_sig, expected_sig):
        raise HTTPException(status_code=400, detail="OAuth state verification failed")
    if purpose != expected_purpose:
        raise HTTPException(status_code=400, detail="OAuth state purpose mismatch")
    try:
        exp = int(exp_str)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid OAuth state expiry")
    if exp < int(time.time()):
        raise HTTPException(status_code=400, detail="OAuth state expired")
    return user_id, nonce


async def _validate_callback_binding(
    request: Request, state: str, expected_purpose: str, db: AsyncSession
) -> str:
    user_id, expected_nonce = _verify_oauth_state_with_nonce(state, expected_purpose)
    cookie_nonce = request.cookies.get(_OAUTH_NONCE_COOKIE)
    if not cookie_nonce or not hmac_lib.compare_digest(cookie_nonce, expected_nonce):
        raise HTTPException(status_code=400, detail="OAuth state nonce mismatch")

    access_cookie = request.cookies.get("access_token")
    if access_cookie:
        current_user = await resolve_authenticated_user(access_cookie, db)
        if not current_user or str(current_user.id) != user_id:
            raise HTTPException(status_code=403, detail="OAuth user mismatch")

    return user_id


def _oauth_error_redirect(frontend_url: str, path: str) -> RedirectResponse:
    resp = RedirectResponse(f"{frontend_url}{path}?calendar=error")
    _clear_oauth_nonce_cookie(resp)
    return resp


@router.get("/google/login")
@limiter.limit("20/minute")
async def google_login(request: Request, current_user: User = Depends(get_current_user)):
    """Redirects the counselor to Google OAuth consent screen."""
    if current_user.role != RoleEnum.counselor:
        raise HTTPException(status_code=403, detail="Only counselors can connect Google Calendar")

    redirect_uri = f"{_frontend_base_url()}/api/auth/google/callback"
    state = _sign_oauth_state("counselor", str(current_user.id))
    nonce = state.split(":", 4)[4]

    params = urllib.parse.urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly",
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
    )
    auth_url = f"https://accounts.google.com/o/oauth2/v2/auth?{params}"
    response = RedirectResponse(auth_url)
    _set_oauth_nonce_cookie(response, nonce)
    return response


@router.get("/google/callback")
@limiter.limit("20/minute")
async def google_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Handles the Google OAuth callback, exchanges code for tokens, and saves them."""
    frontend_url = _frontend_base_url()
    if error or not code or not state:
        return _oauth_error_redirect(frontend_url, "/counselor/availability")

    redirect_uri = f"{frontend_url}/api/auth/google/callback"
    try:
        user_id = await _validate_callback_binding(request, state, "counselor", db)
    except HTTPException:
        return _oauth_error_redirect(frontend_url, "/counselor/availability")

    token_url = "https://oauth2.googleapis.com/token"
    payload = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "client_secret": settings.GOOGLE_CLIENT_SECRET,
        "code": code,
        "grant_type": "authorization_code",
        "redirect_uri": redirect_uri,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(token_url, data=payload)
            if response.status_code != 200:
                logger.error("Failed to get Google tokens: %s", response.text)
                return _oauth_error_redirect(frontend_url, "/counselor/availability")
            data = response.json()
            refresh_token = data.get("refresh_token")
    except httpx.HTTPError as exc:
        logger.error("Google token exchange error: %s", type(exc).__name__)
        return _oauth_error_redirect(frontend_url, "/counselor/availability")

    # Save the refresh token to the counselor profile
    result = await db.execute(select(CounselorProfile).where(CounselorProfile.user_id == user_id))
    profile = result.scalar_one_or_none()

    if not profile:
        return _oauth_error_redirect(frontend_url, "/counselor/availability")

    if refresh_token:
        profile.google_refresh_token = encrypt_token(refresh_token)

    if not profile.google_refresh_token:
        return _oauth_error_redirect(frontend_url, "/counselor/availability")

    profile.google_calendar_id = "primary"
    profile.google_calendar_connected = True

    await db.commit()

    resp = RedirectResponse(f"{frontend_url}/counselor/availability?calendar=connected")
    _clear_oauth_nonce_cookie(resp)
    return resp


@router.get("/google/client/login")
@limiter.limit("20/minute")
async def google_client_login(request: Request, current_user: User = Depends(get_current_user)):
    """Redirects the client to Google OAuth consent screen to connect their calendar."""
    if current_user.role != RoleEnum.client:
        raise HTTPException(status_code=403, detail="Only clients can use this endpoint")

    redirect_uri = f"{_frontend_base_url()}/api/auth/google/client/callback"
    state = _sign_oauth_state("client", str(current_user.id))
    nonce = state.split(":", 4)[4]

    params = urllib.parse.urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "https://www.googleapis.com/auth/calendar.events",
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
    )
    auth_url = f"https://accounts.google.com/o/oauth2/v2/auth?{params}"
    response = RedirectResponse(auth_url)
    _set_oauth_nonce_cookie(response, nonce)
    return response


@router.get("/google/client/callback")
@limiter.limit("20/minute")
async def google_client_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Handles the Google OAuth callback for clients, saves their refresh token."""
    frontend_url = _frontend_base_url()
    if error or not code or not state:
        return _oauth_error_redirect(frontend_url, "/dashboard")

    redirect_uri = f"{frontend_url}/api/auth/google/client/callback"
    try:
        user_id = await _validate_callback_binding(request, state, "client", db)
    except HTTPException:
        return _oauth_error_redirect(frontend_url, "/dashboard")

    token_url = "https://oauth2.googleapis.com/token"
    payload = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "client_secret": settings.GOOGLE_CLIENT_SECRET,
        "code": code,
        "grant_type": "authorization_code",
        "redirect_uri": redirect_uri,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(token_url, data=payload)
            if response.status_code != 200:
                logger.error("Failed to get Google tokens for client: %s", response.text)
                return _oauth_error_redirect(frontend_url, "/dashboard")
            data = response.json()
            refresh_token = data.get("refresh_token")
    except httpx.HTTPError as exc:
        logger.error("Google client token exchange error: %s", type(exc).__name__)
        return _oauth_error_redirect(frontend_url, "/dashboard")

    # Save the refresh token directly on the User record
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if not user:
        return _oauth_error_redirect(frontend_url, "/dashboard")

    if refresh_token:
        user.google_refresh_token = encrypt_token(refresh_token)

    if not user.google_refresh_token:
        return _oauth_error_redirect(frontend_url, "/dashboard")

    user.google_calendar_connected = True
    await db.commit()

    resp = RedirectResponse(f"{frontend_url}/dashboard?calendar=connected")
    _clear_oauth_nonce_cookie(resp)
    return resp
