from urllib.parse import urlparse

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.config import settings

_STATE_CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _extract_origin(url: str) -> str | None:
    parsed = urlparse(url)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return None


class CSRFOriginMiddleware(BaseHTTPMiddleware):
    """Blocks cross-site state-changing cookie requests from untrusted origins."""

    def __init__(self, app, allowed_origins: list[str]):
        super().__init__(app)
        self.allowed_origins = {o.rstrip("/") for o in allowed_origins if o}

    async def dispatch(self, request: Request, call_next) -> Response:
        if request.method in _STATE_CHANGING_METHODS and (
            "access_token" in request.cookies or "refresh_token" in request.cookies
        ):
            origin = request.headers.get("origin")
            referer = request.headers.get("referer")
            sec_fetch_site = request.headers.get("sec-fetch-site")

            if origin is not None:
                if origin.rstrip("/") not in self.allowed_origins:
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "CSRF origin check failed"},
                    )
            elif referer is not None:
                ref_origin = _extract_origin(referer)
                if not ref_origin or ref_origin not in self.allowed_origins:
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "CSRF referer check failed"},
                    )
            else:
                if sec_fetch_site is not None and sec_fetch_site != "same-origin":
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "CSRF cross-site request blocked"},
                    )
                if (
                    settings.ENVIRONMENT == "production"
                    and sec_fetch_site != "same-origin"
                    and not request.headers.get("x-requested-with")
                ):
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "CSRF origin header required"},
                    )

        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        if settings.ENVIRONMENT == "production":
            response.headers["Content-Security-Policy"] = (
                "default-src 'none'; frame-ancestors 'none'"
            )
        else:
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; "
                "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
                "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; "
                "font-src 'self' https://fonts.gstatic.com; "
                "img-src 'self' data: https://fastapi.tiangolo.com https://www.google.com; "
                "connect-src 'self' https://www.googleapis.com"
            )
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        return response
