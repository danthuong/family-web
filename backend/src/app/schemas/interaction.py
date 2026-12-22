import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

from app.core.normalize import clean_lines
from app.models.enums import ReactionKind
from app.schemas.auth import StrictModel


def _not_blank(value: str) -> str:
    value = clean_lines(value)
    if not value:
        raise ValueError("Bình luận đang trống.")
    return value


class CommentIn(StrictModel):
    body: Annotated[str, Field(max_length=2000), AfterValidator(_not_blank)]


class CommentOut(BaseModel):
    id: uuid.UUID
    body: str
    author_name: str
    mine: bool
    can_delete: bool
    created_at: datetime
    edited: bool


class CommentPage(BaseModel):
    items: list[CommentOut]  # cũ → mới
    has_older: bool


class ReactionIn(StrictModel):
    kind: ReactionKind


class ReactorOut(BaseModel):
    name: str
    kind: ReactionKind
