import logging
import secrets

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import APIKeyCookie
from jose import JWTError, jwt
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.config import settings
from app.db.session import get_db
from app.models.user import User
from app.services.auth_service import ALGORITHM, get_password_fingerprint

logger = logging.getLogger(__name__)

# APIKeyCookie reads the JWT from the "access_token" HttpOnly cookie.
# auto_error=False means FastAPI won't throw a 403 automatically —
# we raise our own 401 error for consistent error messaging.
cookie_scheme = APIKeyCookie(name="access_token", auto_error=False)


async def resolve_authenticated_user(token: str | None, db: AsyncSession) -> User | None:
    """Validate an access JWT (including mandatory pwd fingerprint) and return the User or None."""
    if not token:
        return None
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[ALGORITHM])
        if payload.get("type") == "refresh":
            return None
        user_id: str | None = payload.get("sub")
        token_pwd: str | None = payload.get("pwd")
        if not user_id or not token_pwd:
            return None
    except JWTError:
        return None

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user or not user.is_verified:
        return None
    if not secrets.compare_digest(token_pwd, get_password_fingerprint(user.password_hash)):
        return None
    return user


async def get_current_user(
    request: Request,
    token: str = Depends(cookie_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    FastAPI dependency that extracts and validates the JWT from the HttpOnly cookie,
    then loads and returns the corresponding User from the database.

    Raises HTTP 401 if:
      - No token is present in the cookie.
      - The token is expired, malformed, has an invalid signature, or lacks a matching pwd fingerprint.
      - The user ID in the token does not exist or is unverified.
    """
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[ALGORITHM])
        if payload.get("type") == "refresh":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Could not validate credentials",
            )
        user_id: str | None = payload.get("sub")
        token_pwd: str | None = payload.get("pwd")
        if user_id is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Could not validate credentials",
            )
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
        )

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )
    if not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email not verified",
        )
    if not token_pwd or not secrets.compare_digest(
        token_pwd, get_password_fingerprint(user.password_hash)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
        )
    return user


def validate_upload_magic_bytes(content: bytes, content_type: str | None) -> bool:
    """Verify uploaded file header matches the declared PDF/JPEG/PNG MIME type."""
    if content_type == "application/pdf":
        return content.startswith(b"%PDF-")
    if content_type in ("image/jpeg", "image/jpg"):
        return content.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    return False


def require_role(allowed_roles: list[str]):
    """
    Dependency factory that enforces role-based access control (RBAC).

    Usage:
        @router.get("/admin-only", dependencies=[Depends(require_role(["admin"]))])

    Raises HTTP 403 if the authenticated user's role is not in `allowed_roles`.
    """

    async def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role.value not in allowed_roles:
            logger.warning(
                "Access denied for user %s (role=%s) to a route requiring roles: %s",
                current_user.id,
                current_user.role.value,
                allowed_roles,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operation not permitted",
            )
        return current_user

    return role_checker
