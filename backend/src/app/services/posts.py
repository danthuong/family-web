"""Bản tin: tạo, báo cho thành viên, chuyển đổi ra schema."""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.base import utcnow
from app.models import Notification, Post, User
from app.models.enums import PostCategory, UserStatus
from app.schemas.post import PostOut, PostSummary

CATEGORY_LABELS = {
    PostCategory.ANNOUNCEMENT: "Thông báo",
    PostCategory.EVENT: "Sự kiện",
    PostCategory.NEWS: "Tin tức",
    PostCategory.CELEBRATION: "Tin vui",
    PostCategory.OBITUARY: "Tin buồn",
    PostCategory.DONATION: "Công đức",
    PostCategory.EDUCATION: "Khuyến học",
}

Author = aliased(User)
Approver = aliased(User)


def with_names():  # type: ignore[no-untyped-def]
    return (
        select(Post, Author.full_name, Approver.full_name)
        .outerjoin(Author, Author.id == Post.author_id)
        .outerjoin(Approver, Approver.id == Post.approved_by)
        .where(Post.deleted_at.is_(None))
    )


def summary(post: Post, author_name: str | None) -> PostSummary:
    return PostSummary(
        id=post.id,
        title=post.title,
        category=post.category,
        excerpt=post.excerpt,
        pinned=post.pinned,
        event_date=post.event_date,
        event_place=post.event_place,
        published_at=post.published_at,
        author_name=author_name,
    )


def full(post: Post, author_name: str | None, approver_name: str | None) -> PostOut:
    return PostOut(
        **summary(post, author_name).model_dump(),
        body_md=post.body_md,
        approved_by_name=approver_name,
        updated_at=post.updated_at,
    )


def snapshot(post: Post) -> dict[str, Any]:
    return {
        "title": post.title,
        "category": post.category.value,
        "excerpt": post.excerpt,
        "body_md": post.body_md,
        "pinned": post.pinned,
        "event_date": post.event_date.isoformat() if post.event_date else None,
        "event_place": post.event_place,
        "published": post.published_at is not None,
    }


async def publish(db: AsyncSession, post: Post, *, actor: User, notify: bool) -> None:
    """Đăng lần đầu: ghi thời điểm và (tuỳ chọn) báo cho mọi thành viên trong app."""
    post.published_at = utcnow()
    if not notify:
        return
    await db.flush()
    stmt = select(User.id).where(
        User.status == UserStatus.ACTIVE,
        User.email_verified_at.is_not(None),
        User.id != actor.id,
    )
    data = {
        "actor_name": actor.full_name,
        "title": post.title,
        "category_label": CATEGORY_LABELS[post.category],
    }
    for (user_id,) in (await db.execute(stmt)).all():
        db.add(
            Notification(
                user_id=user_id, type="post.published", ref_type="post", ref_id=post.id, data=data
            )
        )


async def get_post(db: AsyncSession, post_id: uuid.UUID, *, include_drafts: bool) -> Any:
    stmt = with_names().where(Post.id == post_id)
    if not include_drafts:
        stmt = stmt.where(Post.published_at.is_not(None))
    return (await db.execute(stmt)).one_or_none()
