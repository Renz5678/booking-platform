import pytest
from fastapi import status
from httpx import AsyncClient
from unittest.mock import patch


pytestmark = pytest.mark.asyncio

async def test_simulate_success_blocked_in_production(async_client: AsyncClient, db):
    """Ensure the dev-only payment simulation endpoint returns 404 in production even for admins."""
    import uuid
    from app.models.user import RoleEnum, User
    from app.services.auth_service import create_access_token, get_password_fingerprint, get_password_hash

    admin = User(
        id=str(uuid.uuid4()),
        email="prod-sim-admin@example.com",
        full_name="Prod Sim Admin",
        password_hash=get_password_hash("AdminPass123!"),
        role=RoleEnum.admin,
        is_verified=True,
    )
    db.add(admin)
    await db.commit()
    token = create_access_token(
        {"sub": admin.id, "role": "admin", "pwd": get_password_fingerprint(admin.password_hash)}
    )
    with patch("app.routers.payments.settings.ENVIRONMENT", "production"):
        response = await async_client.post(
            "/payments/simulate-success/fake-booking-id",
            cookies={"access_token": token},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
    assert response.status_code == status.HTTP_404_NOT_FOUND


async def test_unauthenticated_access_blocked(async_client: AsyncClient):
    """Ensure sensitive endpoints reject requests without a valid token."""
    response = await async_client.get("/bookings/me")
    assert response.status_code == status.HTTP_401_UNAUTHORIZED


async def test_refresh_token_rejected_as_access_token(async_client: AsyncClient):
    """Ensure a refresh JWT cannot be used in place of an access_token cookie."""
    from app.services.auth_service import create_refresh_token

    refresh_jwt = create_refresh_token(data={"sub": "00000000-0000-0000-0000-000000000001"})
    async_client.cookies.set("access_token", refresh_jwt)
    try:
        response = await async_client.get("/auth/me")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED
    finally:
        async_client.cookies.clear()


async def test_availability_rejects_conflicting_day_and_date():
    """Ensure recurring availability rejects a specific_date and vice versa."""
    from datetime import date, time
    from pydantic import ValidationError
    from app.schemas.availability import AvailabilityCreate

    with pytest.raises(ValidationError):
        AvailabilityCreate(
            is_recurring=True,
            day_of_week=1,
            specific_date=date(2026, 11, 15),
            start_time=time(9, 0),
            end_time=time(10, 0),
        )


async def test_verify_captcha_fails_closed_in_production():
    """Ensure missing RECAPTCHA_SECRET_KEY fails closed when ENVIRONMENT is production."""
    from app.services.auth_service import verify_captcha

    with (
        patch("app.services.auth_service.settings.ENVIRONMENT", "production"),
        patch("app.services.auth_service.settings.RECAPTCHA_SECRET_KEY", ""),
    ):
        assert await verify_captcha("dummy_token") is False


async def test_upload_magic_bytes_validation():
    """Ensure spoofed MIME headers without matching magic bytes are rejected."""
    from app.core.security import validate_upload_magic_bytes

    assert validate_upload_magic_bytes(b"%PDF-1.7", "application/pdf") is True
    assert validate_upload_magic_bytes(b"\xff\xd8\xff\xe0", "image/jpeg") is True
    assert validate_upload_magic_bytes(b"\x89PNG\r\n\x1a\n", "image/png") is True
    assert validate_upload_magic_bytes(b"<script>alert(1)</script>", "image/png") is False
    assert validate_upload_magic_bytes(b"%PDF-1.7", "image/jpeg") is False


async def test_disposable_emails_rejected_on_signup_and_contact(async_client: AsyncClient):
    """Ensure disposable/temporary email providers and subdomains are blocked."""
    for bad_email in (
        "throwaway@mailinator.com",
        "bot@sub.yopmail.com",
        "temp@10minutemail.com",
    ):
        resp = await async_client.post(
            "/auth/signup",
            json={
                "full_name": "Temp User",
                "email": bad_email,
                "password": "Password123",
                "captcha_token": "dummy_token",
            },
        )
        assert resp.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY

        contact_resp = await async_client.post(
            "/contact/",
            json={
                "name": "Temp User",
                "email": bad_email,
                "message": "Hello there, testing disposable email.",
                "captcha_token": "dummy_token",
            },
        )
        assert contact_resp.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY


async def test_strict_dns_mx_check_in_production():
    """Ensure production email validation rejects domains without MX/A records."""
    from fastapi import HTTPException
    from app.core.email_validation import verify_email_deliverability

    with (
        patch("app.core.email_validation.settings.ENVIRONMENT", "production"),
        patch("app.core.email_validation._has_valid_mail_dns_sync", return_value=False),
    ):
        with pytest.raises(HTTPException) as exc_info:
            await verify_email_deliverability("user@nonexistent-domain-xyz.com")
        assert exc_info.value.status_code == 400

    with (
        patch("app.core.email_validation.settings.ENVIRONMENT", "production"),
        patch("app.core.email_validation._has_valid_mail_dns_sync", return_value=True),
    ):
        await verify_email_deliverability("user@gmail.com")


async def test_verify_otp_no_user_enumeration_and_unverified_jwt_rejected(
    async_client: AsyncClient, db
):
    """verify-otp must not reveal whether an email exists, and unverified users cannot use JWTs."""
    from app.models.user import User
    from app.services.auth_service import create_access_token, get_password_hash

    resp = await async_client.post(
        "/auth/verify-otp",
        json={"email": "unknown-user@gmail.com", "otp": "123456"},
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST

    bad_format = await async_client.post(
        "/auth/verify-otp",
        json={"email": "unknown-user@gmail.com", "otp": "abc"},
    )
    assert bad_format.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY

    unverified = User(
        email="unverified_jwt@example.com",
        password_hash=get_password_hash("Password123"),
        full_name="Unverified User",
        is_verified=False,
    )
    db.add(unverified)
    await db.commit()
    await db.refresh(unverified)

    token = create_access_token(data={"sub": str(unverified.id)})
    async_client.cookies.set("access_token", token)
    try:
        me_resp = await async_client.get("/auth/me")
        assert me_resp.status_code == status.HTTP_401_UNAUTHORIZED
    finally:
        async_client.cookies.clear()


async def test_client_ip_ignores_spoofed_xff_leftmost():
    """Ensure rate limiter uses rightmost proxy-appended IP, not spoofed leftmost XFF."""
    from starlette.requests import Request
    from app.core.rate_limit import get_client_ip

    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "client": ("10.0.0.1", 12345),
        "headers": [(b"x-forwarded-for", b"1.2.3.4, 203.0.113.99")],
    }
    req = Request(scope)
    assert get_client_ip(req) == "203.0.113.99"


async def test_captcha_rejects_action_mismatch():
    """Ensure reCAPTCHA v3 tokens from another action cannot be replayed."""
    from unittest.mock import AsyncMock, MagicMock
    from app.services.auth_service import verify_captcha

    mock_response = MagicMock()
    mock_response.json.return_value = {
        "success": True,
        "score": 0.9,
        "action": "contact",
    }

    with (
        patch("app.services.auth_service.settings.RECAPTCHA_SECRET_KEY", "secret"),
        patch("httpx.AsyncClient.post", new=AsyncMock(return_value=mock_response)),
    ):
        assert await verify_captcha("valid-token", expected_action="signup") is False
        assert await verify_captcha("valid-token", expected_action="contact") is True


async def test_strict_schedule_window_validation():
    """Ensure schedule validation rejects unaligned, sub-30m, cross-midnight, and >90d slots."""
    from datetime import datetime, timedelta
    from fastapi import HTTPException
    from app.routers.bookings import _validate_schedule_window
    from app.services.calendar_service import MANILA_TZ

    now = datetime(2026, 11, 14, 10, 0, tzinfo=MANILA_TZ)

    # Valid 60-min aligned slot
    _validate_schedule_window(
        datetime(2026, 11, 15, 10, 0, tzinfo=MANILA_TZ),
        datetime(2026, 11, 15, 11, 0, tzinfo=MANILA_TZ),
        now,
    )

    # Unaligned start minute
    with pytest.raises(HTTPException):
        _validate_schedule_window(
            datetime(2026, 11, 15, 10, 5, tzinfo=MANILA_TZ),
            datetime(2026, 11, 15, 11, 5, tzinfo=MANILA_TZ),
            now,
        )

    # Too short (< 30 min)
    with pytest.raises(HTTPException):
        _validate_schedule_window(
            datetime(2026, 11, 15, 10, 0, tzinfo=MANILA_TZ),
            datetime(2026, 11, 15, 10, 15, tzinfo=MANILA_TZ),
            now,
        )

    # Cross-midnight
    with pytest.raises(HTTPException):
        _validate_schedule_window(
            datetime(2026, 11, 15, 23, 30, tzinfo=MANILA_TZ),
            datetime(2026, 11, 16, 0, 30, tzinfo=MANILA_TZ),
            now,
        )

    # More than 90 days in advance
    far_start = now + timedelta(days=95)
    far_start = far_start.replace(minute=0, second=0, microsecond=0)
    with pytest.raises(HTTPException):
        _validate_schedule_window(far_start, far_start + timedelta(hours=1), now)


async def test_csrf_blocks_untrusted_origin_on_cookie_mutation(async_client: AsyncClient):
    """Cross-site state-changing requests with auth cookies must be rejected."""
    async_client.cookies.set("access_token", "fake-token")
    try:
        evil = await async_client.post(
            "/auth/logout",
            headers={"Origin": "https://evil.example"},
        )
        assert evil.status_code == status.HTTP_403_FORBIDDEN

        null_origin = await async_client.post(
            "/auth/logout",
            headers={"Origin": "null"},
        )
        assert null_origin.status_code == status.HTTP_403_FORBIDDEN

        cross_site = await async_client.post(
            "/auth/logout",
            headers={"Sec-Fetch-Site": "cross-site"},
        )
        assert cross_site.status_code == status.HTTP_403_FORBIDDEN
    finally:
        async_client.cookies.clear()


async def test_client_ip_ignores_spoofed_cf_and_x_real_ip():
    """Attackers must not bypass rate limits by sending fake CF-Connecting-IP headers."""
    from starlette.requests import Request
    from app.core.rate_limit import get_client_ip

    scope = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "client": ("10.0.0.1", 12345),
        "headers": [
            (b"cf-connecting-ip", b"198.51.100.1"),
            (b"x-real-ip", b"198.51.100.2"),
            (b"x-forwarded-for", b"1.2.3.4, 203.0.113.55"),
        ],
    }
    req = Request(scope)
    assert get_client_ip(req) == "203.0.113.55"


async def test_counselor_profile_rejects_xss_urls():
    """javascript: and data:text/html URLs must be rejected in counselor profile fields."""
    from pydantic import ValidationError
    from app.schemas.counselor import CounselorProfileUpdate

    with pytest.raises(ValidationError):
        CounselorProfileUpdate(photo_url="javascript:alert(1)")

    with pytest.raises(ValidationError):
        CounselorProfileUpdate(credentials_url="data:text/html;base64,PHNjcmlwdD4=")

    with pytest.raises(ValidationError):
        CounselorProfileUpdate(gcash_qr_url="javascript:alert(1)")

    valid = CounselorProfileUpdate(
        photo_url="https://example.com/photo.jpg",
        credentials_url="data:application/pdf;base64,JVBERi0x",
        gcash_qr_url="data:image/png;base64,iVBORw0KGgo=",
    )
    assert valid.photo_url == "https://example.com/photo.jpg"


async def test_public_counselors_hides_email(async_client: AsyncClient, db):
    """Public counselor directory must not leak counselor email addresses."""
    from app.models.counselor_profile import CounselorProfile
    from app.models.user import RoleEnum, User
    from app.services.auth_service import get_password_hash

    user = User(
        email="private_counselor@example.com",
        password_hash=get_password_hash("Password123"),
        full_name="Dr. Privacy",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    db.add(user)
    await db.flush()
    profile = CounselorProfile(
        user_id=user.id,
        bio="Licensed counselor",
        is_verified=True,
        is_active=True,
    )
    db.add(profile)
    await db.commit()

    resp = await async_client.get("/counselors")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 1
    assert items[0]["user"]["full_name"] == "Dr. Privacy"
    assert "email" not in items[0]["user"]


async def test_oauth_state_rejects_expired_and_wrong_purpose():
    """Google OAuth state tokens must expire and enforce counselor vs client purpose."""
    from fastapi import HTTPException
    from app.routers.calendar import _sign_oauth_state, _verify_oauth_state_with_nonce

    state = _sign_oauth_state("counselor", "user-123")
    user_id, nonce = _verify_oauth_state_with_nonce(state, "counselor")
    assert user_id == "user-123"
    assert nonce

    with pytest.raises(HTTPException):
        _verify_oauth_state_with_nonce(state, "client")

    with patch("app.routers.calendar.time.time", return_value=10_000_000_000):
        with pytest.raises(HTTPException):
            _verify_oauth_state_with_nonce(state, "counselor")


async def test_counselor_invite_token_is_hashed_and_single_use(async_client: AsyncClient, db):
    """Invite tokens must be stored hashed in DB and accepted once via raw token."""
    from sqlalchemy.future import select
    from app.models.user import RoleEnum, User
    from app.services.auth_service import (
        create_access_token,
        get_password_fingerprint,
        get_password_hash,
        hash_reset_token,
    )

    admin_hash = get_password_hash("AdminPass123")
    admin_user = User(
        email="invite_admin@example.com",
        password_hash=admin_hash,
        full_name="Invite Admin",
        role=RoleEnum.admin,
        is_verified=True,
    )
    db.add(admin_user)
    await db.commit()

    captured = {}

    async def fake_send_invite(email: str, token: str):
        captured["email"] = email
        captured["token"] = token

    admin_jwt = create_access_token(
        {"sub": str(admin_user.id), "pwd": get_password_fingerprint(admin_hash)}
    )
    async_client.cookies.set("access_token", admin_jwt)
    try:
        with patch("app.services.email_service.send_counselor_invite_email", side_effect=fake_send_invite):
            resp = await async_client.post(
                "/admin/counselors/invite",
                json={"email": "new_counselor@example.com", "full_name": "Dr. New"},
            )
            assert resp.status_code == 200
    finally:
        async_client.cookies.clear()

    raw_token = captured["token"]
    res = await db.execute(select(User).where(User.email == "new_counselor@example.com"))
    invited = res.scalar_one()
    assert invited.invite_token == hash_reset_token(raw_token)
    assert invited.invite_token != raw_token

    bad = await async_client.post(
        "/auth/accept-invite",
        json={
            "email": "new_counselor@example.com",
            "token": "wrong-token",
            "password": "NewPassword123",
        },
    )
    assert bad.status_code == 400

    ok = await async_client.post(
        "/auth/accept-invite",
        json={
            "email": "new_counselor@example.com",
            "token": raw_token,
            "password": "NewPassword123",
        },
    )
    assert ok.status_code == 200

    replay = await async_client.post(
        "/auth/accept-invite",
        json={
            "email": "new_counselor@example.com",
            "token": raw_token,
            "password": "NewPassword123",
        },
    )
    assert replay.status_code == 400


async def test_normalize_database_url_rewrites_render_and_neon_urls():
    """Render/Neon postgres URLs must rewrite cleanly for asyncpg without sslmode crashes."""
    from app.db.session import normalize_database_url

    url, args = normalize_database_url(
        "postgres://user:pass@ep-cool.neon.tech/db?sslmode=require&channel_binding=require"
    )
    assert url == "postgresql+asyncpg://user:pass@ep-cool.neon.tech/db"
    assert args == {"ssl": "require"}

    url2, args2 = normalize_database_url(
        "postgresql://user:pass@pooler.supabase.com:6543/postgres?sslmode=require"
    )
    assert url2 == "postgresql+asyncpg://user:pass@pooler.supabase.com:6543/postgres"
    assert args2 == {"ssl": "require", "statement_cache_size": 0}

    url3, args3 = normalize_database_url("sqlite+aiosqlite:///:memory:")
    assert url3 == "sqlite+aiosqlite:///:memory:"
    assert args3 == {}


async def test_production_lifespan_rejects_missing_or_placeholder_secrets():
    """Production validation must reject short/placeholder secrets and missing required keys."""
    from app.main import validate_production_settings

    strong = "a" * 40
    base = {
        "ENVIRONMENT": "production",
        "JWT_SECRET": strong,
        "ENCRYPTION_KEY": strong,
        "RECAPTCHA_SECRET_KEY": "real-secret",
        "GOOGLE_REFRESH_TOKEN": "real-refresh",
        "GOOGLE_CLIENT_ID": "real-client-id.apps.googleusercontent.com",
        "GOOGLE_CLIENT_SECRET": "real-google-client-secret",
        "FRONTEND_URL": "https://alaga.ph",
        "DATABASE_URL": "postgresql+asyncpg://user:pass@db.example.com:5432/alaga",
        "REDIS_URL": "redis://red-abc123:6379/0",
    }
    with patch.multiple("app.main.settings", **base):
        validate_production_settings()

    for key, bad_val in (
        ("JWT_SECRET", "short"),
        ("JWT_SECRET", "replace-with-at-least-32-random-characters"),
        ("ENCRYPTION_KEY", "replace-with-at-least-32-random-characters"),
        ("RECAPTCHA_SECRET_KEY", "   "),
        ("GOOGLE_REFRESH_TOKEN", ""),
        ("GOOGLE_CLIENT_ID", "client-id"),
        ("GOOGLE_CLIENT_SECRET", "client-secret"),
        ("FRONTEND_URL", "http://localhost:3000"),
        ("DATABASE_URL", "sqlite+aiosqlite:///:memory:"),
        ("REDIS_URL", "redis://localhost:6379/0"),
    ):
        with patch.multiple("app.main.settings", **{**base, key: bad_val}):
            with pytest.raises(RuntimeError):
                validate_production_settings()


async def test_health_is_exempt_from_rate_limiting(async_client: AsyncClient):
    """Health check endpoint must remain exempt from SlowAPI rate limits."""
    from app.core.rate_limit import limiter

    limiter.reset()
    limiter.enabled = True
    try:
        for _ in range(5):
            resp = await async_client.get("/health")
            assert resp.status_code == 200
            assert resp.json() == {"status": "ok"}
        assert any("health" in route for route in limiter._exempt_routes)
    finally:
        limiter.reset()
        limiter.enabled = False


async def test_csrf_production_fail_closed_and_same_site_blocked(async_client: AsyncClient):
    """Production CSRF middleware must block missing headers and same-site sibling origins."""
    async_client.cookies.set("access_token", "fake-token")
    try:
        same_site = await async_client.post(
            "/auth/logout",
            headers={"Sec-Fetch-Site": "same-site"},
        )
        assert same_site.status_code == status.HTTP_403_FORBIDDEN

        bad_referer = await async_client.post(
            "/auth/logout",
            headers={"Referer": "https://evil.example/page"},
        )
        assert bad_referer.status_code == status.HTTP_403_FORBIDDEN

        with patch("app.middleware.security_headers.settings.ENVIRONMENT", "production"):
            missing = await async_client.post("/auth/logout")
            assert missing.status_code == status.HTTP_403_FORBIDDEN

            with_header = await async_client.post(
                "/auth/logout",
                headers={"X-Requested-With": "XMLHttpRequest"},
            )
            assert with_header.status_code == status.HTTP_200_OK
    finally:
        async_client.cookies.clear()


async def test_password_change_invalidates_other_sessions_and_missing_pwd_claim_rejected(
    async_client: AsyncClient, db
):
    """Tokens without pwd must fail; change-password must invalidate prior sessions and reset tokens."""
    from datetime import datetime, timedelta, timezone
    from app.models.user import User
    from app.routers.availability import _authorize_exclude_booking_id
    from app.services.auth_service import (
        create_access_token,
        create_refresh_token,
        get_password_hash,
        hash_reset_token,
    )
    from starlette.requests import Request

    user = User(
        email="pwd_sec@example.com",
        password_hash=get_password_hash("OldPass123"),
        full_name="Pwd User",
        is_verified=True,
        reset_token_hash=hash_reset_token("reset-tok-value"),
        reset_token_expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    # Legacy tokens without pwd claim are rejected everywhere
    legacy_access = create_access_token(data={"sub": str(user.id)})
    legacy_refresh = create_refresh_token(data={"sub": str(user.id)})
    async_client.cookies.set("access_token", legacy_access)
    try:
        assert (await async_client.get("/auth/me")).status_code == 401
    finally:
        async_client.cookies.clear()

    async_client.cookies.set("refresh_token", legacy_refresh)
    try:
        assert (await async_client.post("/auth/refresh")).status_code == 401
    finally:
        async_client.cookies.clear()

    # Log in normally, change password, confirm old tokens die and reset token clears
    login = await async_client.post(
        "/auth/login",
        json={"email": "pwd_sec@example.com", "password": "OldPass123"},
    )
    assert login.status_code == 200
    old_access = login.cookies["access_token"]
    old_refresh = login.cookies["refresh_token"]

    async_client.cookies.set("access_token", old_access)
    try:
        chg = await async_client.post(
            "/auth/change-password",
            json={"current_password": "OldPass123", "new_password": "NewPass456"},
        )
        assert chg.status_code == 200
    finally:
        async_client.cookies.clear()

    await db.refresh(user)
    assert user.reset_token_hash is None
    assert user.reset_token_expires_at is None

    async_client.cookies.set("access_token", old_access)
    try:
        assert (await async_client.get("/auth/me")).status_code == 401
    finally:
        async_client.cookies.clear()

    async_client.cookies.set("refresh_token", old_refresh)
    try:
        assert (await async_client.post("/auth/refresh")).status_code == 401
    finally:
        async_client.cookies.clear()

    req = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/availability/x/slots",
            "headers": [(b"cookie", f"access_token={old_access}".encode())],
        }
    )
    assert await _authorize_exclude_booking_id(req, db, "some-booking-id") is None


async def test_verify_otp_hides_verified_account_and_cooldown_survives_5_failures(
    async_client: AsyncClient, db
):
    """Verified users cannot be enumerated via verify-otp, and 5 failures do not reset resend cooldown."""
    from datetime import datetime, timedelta, timezone
    from unittest.mock import AsyncMock
    from app.core.rate_limit import limiter
    from app.models.user import User
    from app.services.auth_service import get_password_hash

    verified_user = User(
        email="already_ver@example.com",
        password_hash=get_password_hash("Password123"),
        full_name="Verified User",
        is_verified=True,
    )
    unverified_user = User(
        email="cooldown_otp@example.com",
        password_hash=get_password_hash("Password123"),
        full_name="OTP Cooldown",
        is_verified=False,
        verification_otp="123456",
        verification_otp_expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
    )
    db.add_all([verified_user, unverified_user])
    await db.commit()

    # Verified email returns 400 (not 200 enumeration oracle)
    ver_resp = await async_client.post(
        "/auth/verify-otp",
        json={"email": "already_ver@example.com", "otp": "000000"},
    )
    assert ver_resp.status_code == 400

    # 5 bad attempts clear OTP value but keep expiry so resend cooldown stays active
    for _ in range(5):
        resp = await async_client.post(
            "/auth/verify-otp",
            json={"email": "cooldown_otp@example.com", "otp": "999999"},
        )
        assert resp.status_code == 400

    await db.refresh(unverified_user)
    assert unverified_user.verification_otp is None
    assert unverified_user.verification_otp_expires_at is not None

    limiter.reset()
    limiter.enabled = True
    try:
        with patch("app.routers.auth.send_verification_email", new_callable=AsyncMock) as mock_send:
            resend = await async_client.post(
                "/auth/resend-otp",
                json={"email": "cooldown_otp@example.com"},
            )
            assert resend.status_code == 200
            assert mock_send.await_count == 0
    finally:
        limiter.reset()
        limiter.enabled = False


async def test_expired_login_lockout_resets_attempt_counter(async_client: AsyncClient, db):
    """After a lockout expires, one bad login must not immediately re-lock the account."""
    from datetime import datetime, timedelta, timezone
    from app.models.user import User
    from app.services.auth_service import get_password_hash

    user = User(
        email="lockout_reset@example.com",
        password_hash=get_password_hash("CorrectPass123"),
        full_name="Lockout User",
        is_verified=True,
        failed_login_attempts=5,
        locked_until=datetime.now(timezone.utc) - timedelta(minutes=1),
    )
    db.add(user)
    await db.commit()

    bad = await async_client.post(
        "/auth/login",
        json={"email": "lockout_reset@example.com", "password": "WrongPassword1"},
    )
    assert bad.status_code == 401
    await db.refresh(user)
    assert user.failed_login_attempts == 1
    assert user.locked_until is None


async def test_counselor_profile_update_validates_data_url_magic_bytes_and_preserves_tags(
    async_client: AsyncClient, db
):
    """Profile update must reject spoofed PNG bytes and preserve tags when omitted."""
    import base64
    from pydantic import ValidationError
    from app.models.counselor_profile import CounselorProfile
    from app.models.user import RoleEnum, User
    from app.schemas.counselor import CounselorProfileUpdate
    from app.services.auth_service import (
        create_access_token,
        get_password_fingerprint,
        get_password_hash,
    )

    spoofed_b64 = base64.b64encode(b"<script>alert(1)</script>").decode("ascii")
    with pytest.raises(ValidationError):
        CounselorProfileUpdate(gcash_qr_url=f"data:image/png;base64,{spoofed_b64}")

    valid_png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\nvalid").decode("ascii")
    valid = CounselorProfileUpdate(gcash_qr_url=f"data:image/png;base64,{valid_png_b64}")
    assert valid.gcash_qr_url is not None

    pw_hash = get_password_hash("Password123")
    c_user = User(
        email="tags_keep@example.com",
        password_hash=pw_hash,
        full_name="Tags Counselor",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    db.add(c_user)
    await db.flush()
    profile = CounselorProfile(
        user_id=c_user.id,
        specialization_tags=["Anxiety", "Stress"],
        gcash_qr_url=f"data:image/png;base64,{valid_png_b64}",
        is_verified=True,
        is_active=True,
    )
    db.add(profile)
    await db.commit()

    jwt_tok = create_access_token(
        {"sub": str(c_user.id), "pwd": get_password_fingerprint(pw_hash)}
    )
    async_client.cookies.set("access_token", jwt_tok)
    try:
        resp = await async_client.put(
            "/counselors/me/profile",
            json={"gcash_qr_url": None},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["gcash_qr_url"] is None
        assert data["specialization_tags"] == ["Anxiety", "Stress"]
    finally:
        async_client.cookies.clear()


async def test_oauth_callback_requires_matching_nonce_cookie_and_handles_cancel(
    async_client: AsyncClient,
):
    """OAuth callback must reject missing/mismatched nonce cookies and redirect on cancel."""
    from app.routers.calendar import _sign_oauth_state

    state = _sign_oauth_state("counselor", "user-abc")

    # Missing nonce cookie -> redirect with ?calendar=error
    bad = await async_client.get(
        f"/calendar/google/callback?code=fake&state={state}",
        follow_redirects=False,
    )
    assert bad.status_code == 307
    assert "calendar=error" in bad.headers["location"]

    # Wrong nonce cookie -> redirect with ?calendar=error
    async_client.cookies.set("oauth_state_nonce", "deadbeefdeadbeef")
    try:
        bad2 = await async_client.get(
            f"/calendar/google/callback?code=fake&state={state}",
            follow_redirects=False,
        )
        assert bad2.status_code == 307
        assert "calendar=error" in bad2.headers["location"]
    finally:
        async_client.cookies.clear()

    # Cancel / access_denied -> redirect with ?calendar=error
    cancelled = await async_client.get(
        "/calendar/google/callback?error=access_denied",
        follow_redirects=False,
    )
    assert cancelled.status_code in (302, 307)
    assert "calendar=error" in cancelled.headers["location"]


async def test_captcha_rejects_missing_action_claim():
    """reCAPTCHA response without an action field must fail when expected_action is required."""
    from unittest.mock import AsyncMock, MagicMock
    from app.services.auth_service import verify_captcha

    mock_response = MagicMock()
    mock_response.json.return_value = {"success": True, "score": 0.9}

    with (
        patch("app.services.auth_service.settings.RECAPTCHA_SECRET_KEY", "secret"),
        patch("httpx.AsyncClient.post", new=AsyncMock(return_value=mock_response)),
    ):
        assert await verify_captcha("valid-token", expected_action="login") is False


async def test_dns_cache_does_not_cache_transient_timeout():
    """Transient DNS timeouts must not be cached permanently as invalid domains."""
    from unittest.mock import MagicMock
    import dns.exception
    from app.core import email_validation

    email_validation._DNS_CACHE.clear()
    mx_record = MagicMock()
    mx_record.exchange = "aspmx.l.google.com."
    resolver = MagicMock()
    resolver.resolve.side_effect = [dns.exception.Timeout("timeout"), [mx_record]]

    with patch("app.core.email_validation.dns.resolver.Resolver", return_value=resolver):
        assert email_validation._has_valid_mail_dns_sync("transient-test.com") is False
        assert "transient-test.com" not in email_validation._DNS_CACHE
        assert email_validation._has_valid_mail_dns_sync("transient-test.com") is True
        assert "transient-test.com" in email_validation._DNS_CACHE
    email_validation._DNS_CACHE.clear()


async def test_confirmed_reschedule_blocked_within_24h_prevents_refund_bypass(
    async_client: AsyncClient, db
):
    """Clients must not bypass the 24h no-refund cutoff by rescheduling then cancelling."""
    from datetime import datetime, time, timedelta
    from app.models.availability import Availability
    from app.models.booking import Booking, BookingStatus
    from app.models.counselor_profile import CounselorProfile
    from app.models.payment import Payment, PaymentStatus
    from app.models.user import RoleEnum, User
    from app.services.auth_service import (
        create_access_token,
        get_password_fingerprint,
        get_password_hash,
    )
    from app.services.calendar_service import MANILA_TZ

    pw_hash = get_password_hash("Password123")
    c_user = User(
        email="c_resch@example.com",
        password_hash=pw_hash,
        full_name="C Resch",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    cli_user = User(
        email="cli_resch@example.com",
        password_hash=pw_hash,
        full_name="Cli Resch",
        role=RoleEnum.client,
        is_verified=True,
    )
    db.add_all([c_user, cli_user])
    await db.flush()
    profile = CounselorProfile(user_id=c_user.id, is_verified=True, is_active=True)
    db.add(profile)
    await db.flush()

    now_manila = datetime.now(MANILA_TZ)
    soon_start = (now_manila + timedelta(hours=3)).replace(minute=0, second=0, microsecond=0)
    soon_end = soon_start + timedelta(hours=1)
    later_date = (now_manila + timedelta(days=5)).date()
    db.add(
        Availability(
            counselor_id=profile.id,
            specific_date=later_date,
            start_time=time(9, 0),
            end_time=time(17, 0),
            is_recurring=False,
        )
    )
    booking = Booking(
        client_id=cli_user.id,
        counselor_id=profile.id,
        scheduled_start=soon_start,
        scheduled_end=soon_end,
        status=BookingStatus.confirmed,
    )
    db.add(booking)
    await db.flush()
    db.add(
        Payment(
            booking_id=booking.id,
            amount=700.0,
            currency="PHP",
            provider="manual",
            status=PaymentStatus.paid,
        )
    )
    await db.commit()

    cli_jwt = create_access_token(
        {"sub": str(cli_user.id), "pwd": get_password_fingerprint(pw_hash)}
    )
    async_client.cookies.set("access_token", cli_jwt)
    try:
        resch = await async_client.put(
            f"/bookings/{booking.id}/reschedule",
            json={
                "new_scheduled_start": f"{later_date.isoformat()}T10:00:00+08:00",
                "new_scheduled_end": f"{later_date.isoformat()}T11:00:00+08:00",
            },
        )
        assert resch.status_code == 400

        with patch("app.routers.bookings.send_cancellation_email"):
            cancel = await async_client.post(f"/bookings/{booking.id}/cancel")
        assert cancel.status_code == 200
        assert cancel.json()["refund_issued"] is False
    finally:
        async_client.cookies.clear()


async def test_due_session_reminders_sent_once_and_skips_cancelled(db):
    """Periodic reminder sweeper must send due reminders once and skip cancelled bookings."""
    from datetime import datetime, timedelta
    from unittest.mock import AsyncMock
    from app.models.booking import Booking, BookingStatus
    from app.models.counselor_profile import CounselorProfile
    from app.models.user import RoleEnum, User
    from app.services.calendar_service import MANILA_TZ
    from app.tasks.reminders import send_due_session_reminders

    c_user = User(
        email="c_rem@example.com",
        password_hash="h",
        full_name="C Rem",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    cli_user = User(
        email="cli_rem@example.com",
        password_hash="h",
        full_name="Cli Rem",
        role=RoleEnum.client,
        is_verified=True,
    )
    db.add_all([c_user, cli_user])
    await db.flush()
    profile = CounselorProfile(user_id=c_user.id, is_verified=True, is_active=True)
    db.add(profile)
    await db.flush()

    now_manila = datetime.now(MANILA_TZ)
    b24 = Booking(
        client_id=cli_user.id,
        counselor_id=profile.id,
        scheduled_start=now_manila + timedelta(hours=24),
        scheduled_end=now_manila + timedelta(hours=25),
        status=BookingStatus.confirmed,
    )
    b1 = Booking(
        client_id=cli_user.id,
        counselor_id=profile.id,
        scheduled_start=now_manila + timedelta(hours=1),
        scheduled_end=now_manila + timedelta(hours=2),
        status=BookingStatus.confirmed,
    )
    b_cancelled = Booking(
        client_id=cli_user.id,
        counselor_id=profile.id,
        scheduled_start=now_manila + timedelta(hours=1),
        scheduled_end=now_manila + timedelta(hours=2),
        status=BookingStatus.cancelled,
    )
    db.add_all([b24, b1, b_cancelled])
    await db.commit()

    with patch("app.tasks.reminders.send_session_reminder", new_callable=AsyncMock) as mock_send:
        first_count = await send_due_session_reminders(db)
        second_count = await send_due_session_reminders(db)

    assert first_count == 2
    assert second_count == 0
    assert mock_send.await_count == 2
    await db.refresh(b24)
    await db.refresh(b1)
    assert b24.reminder_24h_sent_at is not None
    assert b1.reminder_1h_sent_at is not None


async def test_available_slots_merges_adjacent_blocks(db):
    """Two adjacent 1-hour blocks must yield a 120-minute slot in get_available_slots."""
    from datetime import datetime, time, timedelta
    from app.models.availability import Availability
    from app.models.counselor_profile import CounselorProfile
    from app.models.user import RoleEnum, User
    from app.services.availability_service import get_available_slots
    from app.services.calendar_service import MANILA_TZ

    c_user = User(
        email="c_adj@example.com",
        password_hash="h",
        full_name="C Adj",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    db.add(c_user)
    await db.flush()
    profile = CounselorProfile(user_id=c_user.id, is_verified=True, is_active=True)
    db.add(profile)
    await db.flush()

    target_date = (datetime.now(MANILA_TZ) + timedelta(days=3)).date()
    db.add_all(
        [
            Availability(
                counselor_id=profile.id,
                specific_date=target_date,
                start_time=time(9, 0),
                end_time=time(10, 0),
                is_recurring=False,
            ),
            Availability(
                counselor_id=profile.id,
                specific_date=target_date,
                start_time=time(10, 0),
                end_time=time(11, 0),
                is_recurring=False,
            ),
        ]
    )
    await db.commit()

    day_str = target_date.isoformat()
    slots = await get_available_slots(db, profile.id, day_str, day_str, duration_minutes=120)
    assert f"{day_str}T09:00:00+08:00" in slots[day_str]["available"]


async def test_get_client_ip_checks_trusted_proxy_and_hops():
    """Untrusted peers cannot spoof X-Forwarded-For, and hop count picks the right client IP."""
    from types import SimpleNamespace
    from app.core.rate_limit import get_client_ip

    untrusted_req = SimpleNamespace(
        client=SimpleNamespace(host="203.0.113.5"),
        headers={"x-forwarded-for": "198.51.100.1"},
    )
    assert get_client_ip(untrusted_req) == "203.0.113.5"

    proxied_req = SimpleNamespace(
        client=SimpleNamespace(host="10.0.0.1"),
        headers={"x-forwarded-for": "198.51.100.9, 172.16.0.2"},
    )
    with patch("app.core.rate_limit.settings.TRUSTED_PROXY_HOPS", 2):
        assert get_client_ip(proxied_req) == "198.51.100.9"


async def test_dns_validation_falls_back_from_noanswer_a_to_aaaa():
    """IPv6-only domains must pass when MX and A return NoAnswer but AAAA exists."""
    import dns.resolver
    from unittest.mock import MagicMock
    from app.core.email_validation import _DNS_CACHE, _has_valid_mail_dns_sync

    domain = "ipv6-only-mail-test.example"
    _DNS_CACHE.pop(domain, None)

    def fake_resolve(qname, rtype):
        if rtype in ("MX", "A"):
            raise dns.resolver.NoAnswer()
        if rtype == "AAAA":
            return [MagicMock()]
        raise dns.resolver.NoAnswer()

    with patch("app.core.email_validation.dns.resolver.Resolver") as mock_resolver_cls:
        mock_resolver_cls.return_value.resolve.side_effect = fake_resolve
        assert _has_valid_mail_dns_sync(domain) is True
    _DNS_CACHE.pop(domain, None)


async def test_failed_session_reminder_releases_claim_for_retry(db):
    """If send_session_reminder returns False, reminder_24h_sent_at must be cleared for retry."""
    from datetime import datetime, timedelta
    from unittest.mock import AsyncMock
    from sqlalchemy.future import select
    from app.models.booking import Booking, BookingStatus
    from app.models.counselor_profile import CounselorProfile
    from app.models.user import RoleEnum, User
    from app.services.calendar_service import MANILA_TZ
    from app.tasks.reminders import send_due_session_reminders

    cli = User(
        email="rem_retry_cli@example.com",
        password_hash="h",
        full_name="Rem Retry Cli",
        role=RoleEnum.client,
        is_verified=True,
    )
    coun_u = User(
        email="rem_retry_coun@example.com",
        password_hash="h",
        full_name="Rem Retry Coun",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    db.add_all([cli, coun_u])
    await db.flush()
    profile = CounselorProfile(user_id=coun_u.id, is_verified=True, is_active=True)
    db.add(profile)
    await db.flush()

    start = datetime.now(MANILA_TZ) + timedelta(hours=24)
    booking = Booking(
        client_id=cli.id,
        counselor_id=profile.id,
        scheduled_start=start,
        scheduled_end=start + timedelta(hours=1),
        status=BookingStatus.confirmed,
    )
    db.add(booking)
    await db.commit()

    with patch("app.tasks.reminders.send_session_reminder", new=AsyncMock(return_value=False)):
        sent = await send_due_session_reminders(db)
    assert sent == 0

    refreshed = (
        await db.execute(select(Booking).where(Booking.id == booking.id))
    ).scalar_one()
    assert refreshed.reminder_24h_sent_at is None


async def test_cancel_booking_rejects_started_confirmed_session(async_client: AsyncClient, db):
    """Clients cannot cancel a confirmed session after its scheduled_start has passed."""
    from datetime import datetime, timedelta
    from app.models.booking import Booking, BookingStatus
    from app.models.counselor_profile import CounselorProfile
    from app.models.user import RoleEnum, User
    from app.services.auth_service import create_access_token, get_password_fingerprint, get_password_hash
    from app.services.calendar_service import MANILA_TZ

    pw_hash = get_password_hash("ClientPass123!")
    cli = User(
        email="past_cancel_cli@example.com",
        password_hash=pw_hash,
        full_name="Past Cancel Cli",
        role=RoleEnum.client,
        is_verified=True,
    )
    coun_u = User(
        email="past_cancel_coun@example.com",
        password_hash="h",
        full_name="Past Cancel Coun",
        role=RoleEnum.counselor,
        is_verified=True,
    )
    db.add_all([cli, coun_u])
    await db.flush()
    profile = CounselorProfile(user_id=coun_u.id, is_verified=True, is_active=True)
    db.add(profile)
    await db.flush()

    started_at = datetime.now(MANILA_TZ) - timedelta(minutes=15)
    booking = Booking(
        client_id=cli.id,
        counselor_id=profile.id,
        scheduled_start=started_at,
        scheduled_end=started_at + timedelta(hours=1),
        status=BookingStatus.confirmed,
    )
    db.add(booking)
    await db.commit()

    token = create_access_token(
        {"sub": cli.id, "role": "client", "pwd": get_password_fingerprint(pw_hash)}
    )
    resp = await async_client.post(
        f"/bookings/{booking.id}/cancel",
        cookies={"access_token": token},
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.asyncio
async def test_resend_otp_skips_invited_counselor(async_client: AsyncClient, db):
    from datetime import datetime, timedelta, timezone
    from unittest.mock import patch

    from app.models.user import RoleEnum, User
    from app.services.auth_service import get_password_hash, hash_reset_token

    invited = User(
        email="invited-counselor@example.com",
        password_hash=get_password_hash("StrongPass1"),
        full_name="Invited Counselor",
        role=RoleEnum.counselor,
        is_verified=False,
        invite_token=hash_reset_token("raw-invite-token"),
        invite_token_expires_at=datetime.now(timezone.utc) + timedelta(days=7),
    )
    db.add(invited)
    await db.commit()

    with patch("app.routers.auth.send_verification_email") as mock_send:
        resp = await async_client.post(
            "/auth/resend-otp",
            json={"email": "invited-counselor@example.com"},
        )
    assert resp.status_code == status.HTTP_200_OK
    mock_send.assert_not_called()
    await db.refresh(invited)
    assert invited.verification_otp is None


@pytest.mark.asyncio
async def test_login_returns_generic_401_when_account_locked(async_client: AsyncClient, db):
    from datetime import datetime, timedelta, timezone

    from app.models.user import RoleEnum, User
    from app.services.auth_service import get_password_hash

    user = User(
        email="locked-admin@example.com",
        password_hash=get_password_hash("StrongPass1"),
        full_name="Locked Admin",
        role=RoleEnum.admin,
        is_verified=True,
        failed_login_attempts=5,
        locked_until=datetime.now(timezone.utc) + timedelta(minutes=10),
    )
    db.add(user)
    await db.commit()

    resp = await async_client.post(
        "/auth/login",
        json={"email": "locked-admin@example.com", "password": "StrongPass1"},
    )
    assert resp.status_code == status.HTTP_401_UNAUTHORIZED
    assert resp.json()["detail"] == "Incorrect email or password"


@pytest.mark.asyncio
async def test_admin_login_uses_shorter_refresh_token_ttl(async_client: AsyncClient, db):
    from datetime import datetime, timezone

    from app.models.user import RoleEnum, User
    from app.services.auth_service import decode_refresh_payload, get_password_hash

    admin_user = User(
        email="ttl-admin@example.com",
        password_hash=get_password_hash("StrongPass1"),
        full_name="TTL Admin",
        role=RoleEnum.admin,
        is_verified=True,
    )
    client_user = User(
        email="ttl-client@example.com",
        password_hash=get_password_hash("StrongPass1"),
        full_name="TTL Client",
        role=RoleEnum.client,
        is_verified=True,
    )
    db.add_all([admin_user, client_user])
    await db.commit()

    admin_resp = await async_client.post(
        "/auth/login",
        json={"email": "ttl-admin@example.com", "password": "StrongPass1"},
    )
    assert admin_resp.status_code == status.HTTP_200_OK
    admin_refresh = admin_resp.cookies.get("refresh_token")
    assert admin_refresh
    admin_exp = decode_refresh_payload(admin_refresh)["exp"]

    client_resp = await async_client.post(
        "/auth/login",
        json={"email": "ttl-client@example.com", "password": "StrongPass1"},
    )
    assert client_resp.status_code == status.HTTP_200_OK
    client_refresh = client_resp.cookies.get("refresh_token")
    assert client_refresh
    client_exp = decode_refresh_payload(client_refresh)["exp"]

    now_ts = datetime.now(timezone.utc).timestamp()
    assert admin_exp - now_ts <= 25 * 3600
    assert client_exp - now_ts >= 6 * 24 * 3600
