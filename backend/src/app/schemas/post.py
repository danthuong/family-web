import uuid
from datetime import date, datetime
from typing import Annotated

from pydantic import BaseModel, Field

from app.core.normalize import PlaceText
from app.models.enums import PostCategory
from app.schemas.auth import StrictModel
from app.schemas.media import MediaOut

Title = Annotated[str, Field(min_length=3, max_length=300)]
Excerpt = Annotated[str, Field(max_length=600)]
Body = Annotated[str, Field(max_length=50_000)]
Place = Annotated[str, Field(max_length=300)]


class PostCreatePayload(StrictModel):
    """Đề xuất đăng bản tin (member gửi, admin duyệt; admin gửi thì đăng ngay)."""

    title: Title
    category: PostCategory
    excerpt: Excerpt | None = None
    body_md: Body = ""
    event_date: date | None = None
    event_place: PlaceText = None
    cover_media_id: uuid.UUID | None = None
    # Ảnh/tài liệu đính kèm, theo thứ tự hiển thị.
    media_ids: Annotated[list[uuid.UUID], Field(max_length=30)] = []


class PostIn(PostCreatePayload):
    """Admin soạn/sửa trực tiếp."""

    pinned: bool = False
    publish: bool = True  # false = lưu nháp
    notify: bool = True  # lần đầu đăng: báo cho mọi thành viên


class PostSummary(BaseModel):
    id: uuid.UUID
    title: str
    category: PostCategory
    excerpt: str | None
    pinned: bool
    event_date: date | None
    event_place: str | None
    published_at: datetime | None
    author_name: str | None
    cover_url: str | None = None
    cover_thumb_url: str | None = None


class PostOut(PostSummary):
    body_md: str
    cover_media_id: uuid.UUID | None
    cover: MediaOut | None = None
    media: list[MediaOut] = []
    approved_by_name: str | None
    updated_at: datetime


class PostPage(BaseModel):
    items: list[PostSummary]
    total: int
