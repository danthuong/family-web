import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.auth import StrictModel

Caption = Annotated[str, Field(max_length=1000)]
Year = Annotated[int, Field(ge=1000, le=2200)]


class UploadIn(StrictModel):
    filename: Annotated[str, Field(min_length=1, max_length=255)]
    content_type: Annotated[str, Field(max_length=100)]
    size: Annotated[int, Field(gt=0)]


class UploadOut(BaseModel):
    id: uuid.UUID
    upload_url: str
    method: Literal["PUT"] = "PUT"
    headers: dict[str, str]


class MediaItemIn(StrictModel):
    media_id: uuid.UUID
    caption: Caption | None = None


class MediaUploadPayload(StrictModel):
    """Đề xuất đưa ảnh/tài liệu vào thư viện (member gửi, admin duyệt)."""

    items: Annotated[list[MediaItemIn], Field(min_length=1, max_length=30)]
    person_ids: Annotated[list[uuid.UUID], Field(max_length=50)] = []
    taken_y: Year | None = None
    # Dùng ảnh đầu tiên làm ảnh đại diện cho người này.
    avatar_for: uuid.UUID | None = None


class MediaEditIn(StrictModel):
    caption: Caption | None = None
    taken_y: Year | None = None
    person_ids: Annotated[list[uuid.UUID], Field(max_length=50)] = []


class PersonRef(BaseModel):
    id: uuid.UUID
    full_name: str


class MediaOut(BaseModel):
    id: uuid.UUID
    kind: Literal["image", "document"]
    mime: str
    status: str
    width: int | None
    height: int | None
    size: int
    caption: str | None
    taken_y: int | None
    filename: str | None
    thumb_url: str | None
    file_url: str
    uploaded_by_name: str | None
    created_at: datetime
    people: list[PersonRef] = []


class UploadStatusOut(BaseModel):
    """waiting: chưa nhận được file · processing: worker đang xử lý · failed: xem `error`."""

    id: uuid.UUID
    state: Literal["waiting", "processing", "ready", "failed"]
    error: str | None = None
    media: MediaOut | None = None


class MediaPage(BaseModel):
    items: list[MediaOut]
    total: int
