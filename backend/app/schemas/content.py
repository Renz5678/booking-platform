from pydantic import BaseModel, Field


class ContentUpdate(BaseModel):
    value: str = Field(..., max_length=10000)


class ContentResponse(BaseModel):
    key: str
    value: str
    updated_at: str | None = None
