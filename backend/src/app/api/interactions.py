"""Cảm xúc và bình luận dưới bản tin. Mọi thành viên đã duyệt đều dùng được."""

import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import DB, AuthContext, Member, client_ip
from app.db.base import utcnow
from app.models import Post, PostComment, PostReaction, User
from app.models.enums import UserRole
from app.schemas.interaction import CommentIn, CommentOut, CommentPage, ReactionIn, ReactorOut
from app.schemas.post import ReactionsOut
from app.services import idempotency, interactions, rate_limit
from app.services.audit import audit

router = APIRouter(tags=["interactions"])


async def _post(db: DB, post_id: uuid.UUID) -> Post:
    """Chỉ bài đang đăng: nháp và bài đã xoá coi như không có."""
    stmt = select(Post).where(
        Post.id == post_id, Post.deleted_at.is_(None), Post.published_at.is_not(None)
    )
    post = (await db.execute(stmt)).scalar_one_or_none()
    if post is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy bản tin.")
    return post


# ---------- Cảm xúc ----------


@router.put("/posts/{post_id}/reaction")
async def react(post_id: uuid.UUID, body: ReactionIn, auth: Member, db: DB) -> ReactionsOut:
    await rate_limit.enforce(db, f"react:user:{auth.user.id}", limit=120, window_seconds=600)
    post = await _post(db, post_id)
    if body.kind not in interactions.allowed_reactions(post.category):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Cảm xúc này không dùng cho tin buồn."
        )
    stmt = insert(PostReaction).values(post_id=post.id, user_id=auth.user.id, kind=body.kind)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=["post_id", "user_id"], set_={"kind": body.kind, "created_at": utcnow()}
        )
    )
    await db.commit()
    return await interactions.reactions(db, post, auth.user.id)


@router.delete("/posts/{post_id}/reaction")
async def unreact(post_id: uuid.UUID, auth: Member, db: DB) -> ReactionsOut:
    await rate_limit.enforce(db, f"react:user:{auth.user.id}", limit=120, window_seconds=600)
    post = await _post(db, post_id)
    await db.execute(
        delete(PostReaction).where(
            PostReaction.post_id == post.id, PostReaction.user_id == auth.user.id
        )
    )
    await db.commit()
    return await interactions.reactions(db, post, auth.user.id)


@router.get("/posts/{post_id}/reactions")
async def reactors(post_id: uuid.UUID, db: DB) -> list[ReactorOut]:
    """Ai đã bày tỏ cảm xúc, mới nhất trước."""
    post = await _post(db, post_id)
    stmt = (
        select(User.full_name, PostReaction.kind)
        .join(User, User.id == PostReaction.user_id)
        .where(PostReaction.post_id == post.id)
        .where(PostReaction.kind.in_(interactions.allowed_reactions(post.category)))
        .order_by(PostReaction.created_at.desc())
        .limit(200)
    )
    return [ReactorOut(name=name, kind=kind) for name, kind in (await db.execute(stmt)).all()]


# ---------- Bình luận ----------


def _out(comment: PostComment, name: str | None, auth: AuthContext) -> CommentOut:
    mine = comment.user_id == auth.user.id
    return CommentOut(
        id=comment.id,
        body=comment.body,
        author_name=name or "Thành viên cũ",
        mine=mine,
        can_delete=mine or auth.user.role == UserRole.ADMIN,
        created_at=comment.created_at,
        edited=comment.edited_at is not None,
    )


@router.get("/posts/{post_id}/comments")
async def list_comments(
    post_id: uuid.UUID,
    auth: Member,
    db: DB,
    before: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> CommentPage:
    """Các bình luận mới nhất (xếp cũ → mới). `before`: lấy tiếp phần cũ hơn bình luận này."""
    await _post(db, post_id)
    stmt = (
        select(PostComment, User.full_name)
        .outerjoin(User, User.id == PostComment.user_id)
        .where(PostComment.post_id == post_id, PostComment.deleted_at.is_(None))
        .order_by(PostComment.created_at.desc(), PostComment.id.desc())
        .limit(limit + 1)
    )
    if before is not None:
        # Mốc có thể vừa bị xoá: vẫn dùng được vì chỉ xoá mềm.
        mark = await db.get(PostComment, before)
        if mark is None or mark.post_id != post_id:
            return CommentPage(items=[], has_older=False)
        stmt = stmt.where(
            tuple_(PostComment.created_at, PostComment.id) < tuple_(mark.created_at, mark.id)
        )
    rows = (await db.execute(stmt)).all()
    items = [_out(c, name, auth) for c, name in rows[:limit]]
    return CommentPage(items=items[::-1], has_older=len(rows) > limit)


@router.post("/posts/{post_id}/comments", status_code=status.HTTP_201_CREATED)
async def add_comment(
    post_id: uuid.UUID, body: CommentIn, auth: Member, db: DB, key: idempotency.Key = None
) -> CommentOut:
    await rate_limit.enforce(db, f"comment:user:{auth.user.id}", limit=20, window_seconds=600)
    return await idempotency.run(  # type: ignore[return-value]
        db,
        user_id=auth.user.id,
        key=key,
        scope=f"comments.create:{post_id}",
        body=body,
        status_code=201,
        handler=lambda: _add_comment(post_id, body, auth, db),
    )


async def _add_comment(
    post_id: uuid.UUID, body: CommentIn, auth: AuthContext, db: DB
) -> CommentOut:
    post = await _post(db, post_id)
    comment = PostComment(post_id=post.id, user_id=auth.user.id, body=body.body)
    db.add(comment)
    await db.flush()
    await interactions.notify_comment(db, post, comment, auth.user)
    await db.commit()
    return _out(comment, auth.user.full_name, auth)


async def _comment(db: DB, comment_id: uuid.UUID) -> PostComment:
    comment = await db.get(PostComment, comment_id, with_for_update=True)
    if comment is None or comment.deleted_at is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Bình luận không còn.")
    await _post(db, comment.post_id)
    return comment


@router.put("/comments/{comment_id}")
async def edit_comment(comment_id: uuid.UUID, body: CommentIn, auth: Member, db: DB) -> CommentOut:
    comment = await _comment(db, comment_id)
    if comment.user_id != auth.user.id:  # admin xoá được, nhưng không sửa lời người khác
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Bạn chỉ sửa được bình luận của mình."
        )
    if comment.body != body.body:
        comment.body = body.body
        comment.edited_at = utcnow()
    await db.commit()
    return _out(comment, auth.user.full_name, auth)


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_comment(comment_id: uuid.UUID, request: Request, auth: Member, db: DB) -> None:
    comment = await _comment(db, comment_id)
    if comment.user_id != auth.user.id:
        if auth.user.role != UserRole.ADMIN:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, detail="Bạn chỉ xoá được bình luận của mình."
            )
        audit(
            db,
            action="comment.deleted",
            entity="comment",
            entity_id=comment.id,
            actor_id=auth.user.id,
            before={
                "post_id": str(comment.post_id),
                "user_id": str(comment.user_id) if comment.user_id else None,
                "body": comment.body,
            },
            ip=client_ip(request),
        )
    comment.deleted_at = utcnow()
    await db.commit()
