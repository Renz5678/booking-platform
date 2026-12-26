from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
import sentry_sdk
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.config import settings
from app.core.rate_limit import limiter
from app.db.session import engine
from app.middleware.logging import AuditLoggingMiddleware
from app.middleware.security_headers import CSRFOriginMiddleware, SecurityHeadersMiddleware
from app.routers import admin, auth, availability, bookings, calendar, contact, counselors, payments


def validate_production_settings() -> None:
    """Fail fast on missing, short, or placeholder production settings."""
    if settings.ENVIRONMENT != "production":
        return
    if len(settings.JWT_SECRET) < 32 or settings.JWT_SECRET.startswith("replace-with-"):
        raise RuntimeError("JWT_SECRET must be a random string of at least 32 characters in production")
    if len(settings.ENCRYPTION_KEY) < 32 or settings.ENCRYPTION_KEY.startswith("replace-with-"):
        raise RuntimeError("ENCRYPTION_KEY must be a random string of at least 32 characters in production")
    if not settings.RECAPTCHA_SECRET_KEY.strip():
        raise RuntimeError("RECAPTCHA_SECRET_KEY is required in production")
    if not settings.GOOGLE_REFRESH_TOKEN or not settings.GOOGLE_REFRESH_TOKEN.strip():
        raise RuntimeError("GOOGLE_REFRESH_TOKEN is required in production")
    if not settings.GOOGLE_CLIENT_ID.strip() or settings.GOOGLE_CLIENT_ID.strip() in {
        "client-id",
        "your-google-client-id",
    }:
        raise RuntimeError("GOOGLE_CLIENT_ID must be set to a real value in production")
    if not settings.GOOGLE_CLIENT_SECRET.strip() or settings.GOOGLE_CLIENT_SECRET.strip() in {
        "client-secret",
        "your-google-client-secret",
    }:
        raise RuntimeError("GOOGLE_CLIENT_SECRET must be set to a real value in production")
    frontend = settings.FRONTEND_URL.strip().lower()
    if not frontend.startswith("https://") or "localhost" in frontend or "127.0.0.1" in frontend:
        raise RuntimeError("FRONTEND_URL must use https:// and must not point to localhost in production")
    db_url = settings.DATABASE_URL.strip().lower()
    if db_url.startswith("sqlite") or "localhost" in db_url or "127.0.0.1" in db_url:
        raise RuntimeError("DATABASE_URL must point to a remote Postgres instance in production")
    if "localhost" in settings.REDIS_URL or "127.0.0.1" in settings.REDIS_URL:
        raise RuntimeError("REDIS_URL must point to a remote Redis instance in production")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_production_settings()
    yield
    await engine.dispose()


is_production_env = settings.ENVIRONMENT == "production"

app = FastAPI(
    title="Alaga API",
    description="Backend API for the Alaga counseling platform",
    version="1.0.0",
    lifespan=lifespan,
    docs_url=None if is_production_env else "/docs",
    redoc_url=None if is_production_env else "/redoc",
    openapi_url=None if is_production_env else "/openapi.json",
)

if settings.SENTRY_DSN:
    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.SENTRY_ENVIRONMENT or settings.ENVIRONMENT,
        traces_sample_rate=0.1 if is_production_env else 1.0,
        profiles_sample_rate=0.1 if is_production_env else 1.0,
        send_default_pii=False,
    )

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

allowed_origins = [settings.FRONTEND_URL.rstrip("/")]
if settings.CORS_ORIGINS:
    for origin in settings.CORS_ORIGINS.split(","):
        cleaned = origin.strip().rstrip("/")
        if cleaned and cleaned not in allowed_origins:
            allowed_origins.append(cleaned)

# LIFO order: CORSMiddleware is outermost, then SecurityHeaders, AuditLogging, SlowAPI, CSRF.
app.add_middleware(CSRFOriginMiddleware, allowed_origins=allowed_origins)
app.add_middleware(SlowAPIMiddleware)
app.add_middleware(AuditLoggingMiddleware)
app.add_middleware(SecurityHeadersMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Requested-With"],
)

app.include_router(auth.router)
app.include_router(counselors.router)
app.include_router(availability.router)
app.include_router(calendar.router)
app.include_router(bookings.router)
app.include_router(payments.router)
app.include_router(contact.router)
app.include_router(admin.router)


@app.get("/health")
@limiter.exempt
async def health_check(request: Request):
    """Health check endpoint to verify the API is running."""
    return {"status": "ok"}
