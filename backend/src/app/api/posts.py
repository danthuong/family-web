"""Bản tin: member đọc; admin soạn/sửa/xoá trực tiếp.

Member đề xuất bản tin qua /api/requests (kind=post_create), admin duyệt.
"""

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import func, select

from app.api.deps import DB, Admin, Member, client_ip
from app.db.base import utcnow
from app.models import Post
from app.models.enums import PostCategory
from app.schemas.post import PostIn, PostOut, PostPage
from app.services import idempotency, interactions, posts
from app.services import media as media_svc
from app.services.audit import audit

router = APIRouter(prefix="/posts", tags=["posts"])
admin_router = APIRouter(prefix="/posts", tags=["admin"])

NOT_FOUND = "Không tìm thấy bản tin."


async def _page(
    db: DB,
    *,
    category: PostCategory | None,
    drafts: bool,
    limit: int,
    offset: int,
    upcoming: bool = False,
) -> PostPage:
    stmt = posts.with_names()
    if not drafts:
        stmt = stmt.where(Post.published_at.is_not(None))
    if category:
        stmt = stmt.where(Post.category == category)
    if upcoming:
        stmt = stmt.where(Post.event_date >= date.today())
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    order = (
        (Post.event_date.asc(),)
        if upcoming
        else (Post.pinned.desc(), Post.published_at.desc().nulls_first(), Post.created_at.desc())
    )
    rows = (await db.execute(stmt.order_by(*order).limit(limit).offset(offset))).all()
    items = [posts.summary(p, a) for p, a, _ in rows]
    await posts.attach_covers(db, items, [p for p, _, _ in rows])
    await interactions.attach_counts(db, items)
    return PostPage(items=items, total=total)


@router.get("")
async def list_posts(
    db: DB,
    category: PostCategory | None = None,
    upcoming: bool = False,
    limit: Annotated[int, Query(ge=1, le=50)] = 12,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> PostPage:
    """Mới nhất trước (tin ghim lên đầu). `upcoming=true`: sự kiện từ hôm nay, gần nhất trước."""
    return await _page(
        db, category=category, drafts=False, limit=limit, offset=offset, upcoming=upcoming
    )


@router.get("/{post_id}")
async def get_post(post_id: uuid.UUID, auth: Member, db: DB) -> PostOut:
    row = await posts.get_post(db, post_id, include_drafts=False)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)
    return await posts.full(db, *row, viewer_id=auth.user.id)


# ---------- Admin ----------


@admin_router.get("")
async def admin_list_posts(
    db: DB,
    category: PostCategory | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> PostPage:
    return await _page(db, category=category, drafts=True, limit=limit, offset=offset)


@admin_router.get("/{post_id}")
async def admin_get_post(post_id: uuid.UUID, auth: Admin, db: DB) -> PostOut:
    row = await posts.get_post(db, post_id, include_drafts=True)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)
    return await posts.full(db, *row, viewer_id=auth.user.id)


async def _fill(db: DB, post: Post, body: PostIn) -> None:
    for f in ("title", "category", "excerpt", "body_md", "event_date", "event_place", "pinned"):
        setattr(post, f, getattr(body, f))
    # Admin gắn ảnh trực tiếp → ảnh được duyệt luôn.
    ids = [*([body.cover_media_id] if body.cover_media_id else []), *body.media_ids]
    found = await media_svc.load_many(db, ids)
    if media_svc.usable_issues(found, ids):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Có ảnh/tài liệu không còn hoặc chưa tải lên xong.",
        )
    if body.cover_media_id and media_svc.kind_of(found[body.cover_media_id]) != "image":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Ảnh bìa phải là ảnh.")
    media_svc.approve(found.values())
    post.cover_media_id = body.cover_media_id
    await db.flush()
    await media_svc.set_post_media(db, post.id, body.media_ids)


@admin_router.post("", status_code=status.HTTP_201_CREATED)
async def create_post(
    body: PostIn, request: Request, auth: Admin, db: DB, key: idempotency.Key = None
) -> PostOut:
    return await idempotency.run(  # type: ignore[return-value]
        db,
        user_id=auth.user.id,
        key=key,
        scope="posts.create",
        body=body,
        status_code=201,
        handler=lambda: _create_post(body, request, auth, db),
    )


async def _create_post(body: PostIn, request: Request, auth: Admin, db: DB) -> PostOut:
    post = Post(author_id=auth.user.id, approved_by=auth.user.id)
    db.add(post)
    await _fill(db, post, body)
    if body.publish:
        await posts.publish(db, post, actor=auth.user, notify=body.notify)
    audit(
        db,
        action="post.published" if body.publish else "post.created",
        entity="post",
        entity_id=post.id,
        actor_id=auth.user.id,
        after=posts.snapshot(post),
        ip=client_ip(request),
    )
    await db.commit()
    return await admin_get_post(post.id, auth, db)


@admin_router.put("/{post_id}")
async def update_post(
    post_id: uuid.UUID, body: PostIn, request: Request, auth: Admin, db: DB
) -> PostOut:
    post = await db.get(Post, post_id, with_for_update=True)
    if post is None or post.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)
    before = posts.snapshot(post)
    await _fill(db, post, body)
    first_publish = body.publish and post.published_at is None
    if first_publish:
        await posts.publish(db, post, actor=auth.user, notify=body.notify)
    elif not body.publish:
        post.published_at = None  # gỡ xuống thành nháp
    audit(
        db,
        action="post.published" if first_publish else "post.updated",
        entity="post",
        entity_id=post.id,
        actor_id=auth.user.id,
        before=before,
        after=posts.snapshot(post),
        ip=client_ip(request),
    )
    await db.commit()
    return await admin_get_post(post.id, auth, db)


@admin_router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(post_id: uuid.UUID, request: Request, auth: Admin, db: DB) -> None:
    post = await db.get(Post, post_id, with_for_update=True)
    if post is None or post.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)
    post.deleted_at = utcnow()
    audit(
        db,
        action="post.deleted",
        entity="post",
        entity_id=post.id,
        actor_id=auth.user.id,
        before=posts.snapshot(post),
        ip=client_ip(request),
    )
    await db.commit()
