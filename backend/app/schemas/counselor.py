import base64
import binascii
import re

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.security import validate_upload_magic_bytes
from app.schemas.user import UserResponse

_HTTP_URL_RE = re.compile(r"^https?://[^\s<>\"']{1,2040}$", re.IGNORECASE)
_LOCAL_IMAGE_PATH_RE = re.compile(r"^/images/[a-zA-Z0-9._-]+\.(?:jpe?g|png|webp)$", re.IGNORECASE)
_CREDENTIAL_DATA_RE = re.compile(
    r"^data:(application/pdf|image/jpeg|image/jpg|image/png);base64,([A-Za-z0-9+/=]+)$"
)
_QR_DATA_RE = re.compile(
    r"^data:(image/jpeg|image/jpg|image/png);base64,([A-Za-z0-9+/=]+)$"
)
_MAX_DECODED_BYTES = 5 * 1024 * 1024
_MAX_DATA_URL_LEN = 7_500_000  # ~5MB binary encoded in base64


def _validate_data_url_magic(value: str, pattern: re.Pattern[str], label: str) -> str:
    match = pattern.match(value)
    if not match:
        raise ValueError(f"Invalid {label} data URL format")
    mime_type, b64_payload = match.group(1), match.group(2)
    try:
        raw_bytes = base64.b64decode(b64_payload, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError(f"{label} contains invalid base64 data")
    if len(raw_bytes) > _MAX_DECODED_BYTES:
        raise ValueError(f"{label} exceeds 5MB limit")
    if not validate_upload_magic_bytes(raw_bytes, mime_type):
        raise ValueError(f"{label} file content does not match declared MIME type")
    return value


class PublicUserResponse(BaseModel):
    """Minimal public user identity — excludes email and internal flags."""

    id: str
    full_name: str

    model_config = ConfigDict(from_attributes=True)


class CounselorProfileBase(BaseModel):
    bio: str | None = Field(default=None, max_length=2000)
    photo_url: str | None = Field(default=None, max_length=2048)
    specialization_tags: list[str] = Field(default_factory=list, max_length=20)
    credentials_url: str | None = Field(default=None, max_length=_MAX_DATA_URL_LEN)
    gcash_number: str | None = Field(default=None, max_length=30)
    gcash_qr_url: str | None = Field(default=None, max_length=_MAX_DATA_URL_LEN)

    @field_validator("photo_url")
    @classmethod
    def validate_photo_url(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        v = v.strip()
        if not (_HTTP_URL_RE.match(v) or _LOCAL_IMAGE_PATH_RE.match(v)):
            raise ValueError("photo_url must be a valid http(s) URL or /images/ path")
        return v

    @field_validator("credentials_url")
    @classmethod
    def validate_credentials_url(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        v = v.strip()
        if _HTTP_URL_RE.match(v):
            return v
        if _CREDENTIAL_DATA_RE.match(v):
            return _validate_data_url_magic(v, _CREDENTIAL_DATA_RE, "credentials_url")
        raise ValueError("credentials_url must be an http(s) URL or PDF/JPG/PNG data URL")

    @field_validator("gcash_qr_url")
    @classmethod
    def validate_gcash_qr_url(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        v = v.strip()
        if _HTTP_URL_RE.match(v):
            return v
        if _QR_DATA_RE.match(v):
            return _validate_data_url_magic(v, _QR_DATA_RE, "gcash_qr_url")
        raise ValueError("gcash_qr_url must be an http(s) URL or JPG/PNG data URL")

    @field_validator("specialization_tags")
    @classmethod
    def validate_tags(cls, tags: list[str]) -> list[str]:
        cleaned = []
        for tag in tags:
            t = tag.strip()
            if len(t) > 60:
                raise ValueError("Each specialization tag must be at most 60 characters")
            if t:
                cleaned.append(t)
        return cleaned


class CounselorProfileUpdate(CounselorProfileBase):
    pass


# Profile data returned to the public (clients browsing)
class CounselorProfilePublicResponse(BaseModel):
    id: str
    bio: str | None
    photo_url: str | None
    specialization_tags: list[str]
    user: PublicUserResponse

    model_config = ConfigDict(from_attributes=True)


# Profile data returned to the counselor themselves or admins (includes private fields)
class CounselorProfilePrivateResponse(CounselorProfilePublicResponse):
    user: UserResponse
    is_verified: bool
    is_active: bool
    credentials_url: str | None
    google_calendar_connected: bool
    gcash_number: str | None = None
    gcash_qr_url: str | None = None

    model_config = ConfigDict(from_attributes=True)
