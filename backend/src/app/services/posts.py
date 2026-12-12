"""Bản tin: tạo, báo cho thành viên, chuyển đổi ra schema."""

import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.db.base import utcnow
from app.models import Media, Notification, Post, User
from app.models.enums import MediaStatus, PostCategory, UserStatus
from app.schemas.post import PostOut, PostSummary
from app.services import media as media_svc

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


async def attach_covers(
    db: AsyncSession, items: list[PostSummary], posts_: list[Post]
) -> list[PostSummary]:
    """URL ảnh bìa — chỉ khi ảnh còn trong thư viện (đã duyệt)."""
    cover_ids = {p.cover_media_id for p in posts_ if p.cover_media_id}
    if not cover_ids:
        return items
    ok = set(
        (
            await db.execute(
                select(Media.id).where(
                    Media.id.in_(cover_ids), Media.status == MediaStatus.APPROVED
                )
            )
        ).scalars()
    )
    for item, post in zip(items, posts_, strict=True):
        if post.cover_media_id in ok:
            item.cover_url = media_svc.file_url(post.cover_media_id)
            item.cover_thumb_url = media_svc.thumb_url(post.cover_media_id)
    return items


async def full(
    db: AsyncSession, post: Post, author_name: str | None, approver_name: str | None
) -> PostOut:
    (head,) = await attach_covers(db, [summary(post, author_name)], [post])
    attachments = await media_svc.post_media(db, post.id)
    cover = None
    if head.cover_url and post.cover_media_id:
        cover_row = await db.get(Media, post.cover_media_id)
        cover = (await media_svc.to_out(db, [cover_row]))[0] if cover_row else None
    return PostOut(
        **head.model_dump(),
        body_md=post.body_md,
        cover_media_id=post.cover_media_id,
        cover=cover,
        media=await media_svc.to_out(db, attachments),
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
        "cover_media_id": str(post.cover_media_id) if post.cover_media_id else None,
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
