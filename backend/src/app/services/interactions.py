"""Tương tác dưới bản tin: cảm xúc, bình luận và thông báo kèm theo."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.models import Notification, Post, PostComment, PostReaction, User
from app.models.enums import PostCategory, ReactionKind, UserStatus
from app.schemas.post import PostSummary, ReactionsOut
from app.services import push


def allowed_reactions(category: PostCategory) -> list[ReactionKind]:
    if category == PostCategory.OBITUARY:
        return [ReactionKind.RESPECT, ReactionKind.SAD]
    return list(ReactionKind)


async def reactions(db: AsyncSession, post: Post, viewer_id: uuid.UUID) -> ReactionsOut:
    stmt = (
        select(PostReaction.kind, func.count(), func.bool_or(PostReaction.user_id == viewer_id))
        .where(PostReaction.post_id == post.id)
        .group_by(PostReaction.kind)
    )
    rows = (await db.execute(stmt)).all()
    allowed = allowed_reactions(post.category)
    # Bài đổi loại sang tin buồn: cảm xúc không còn hợp thì không hiện nữa.
    return ReactionsOut(
        counts={kind: n for kind, n, _ in rows if kind in allowed},
        mine=next((kind for kind, _, me in rows if me and kind in allowed), None),
        allowed=allowed,
    )


async def attach_counts(db: AsyncSession, items: list[PostSummary]) -> None:
    ids = [i.id for i in items]
    if not ids:
        return
    comments = select(PostComment.post_id, func.count()).where(
        PostComment.post_id.in_(ids), PostComment.deleted_at.is_(None)
    )
    reacts = select(PostReaction.post_id, func.count()).where(PostReaction.post_id.in_(ids))
    n_comments = {k: n for k, n in await db.execute(comments.group_by(PostComment.post_id))}
    n_reacts = {k: n for k, n in await db.execute(reacts.group_by(PostReaction.post_id))}
    for item in items:
        item.comment_count = n_comments.get(item.id, 0)
        item.reaction_count = n_reacts.get(item.id, 0)


async def notify_comment(db: AsyncSession, post: Post, comment: PostComment, actor: User) -> None:
    """Báo ở chuông cho người đăng bài và những người đã bình luận; chỉ người đăng nhận thông báo
    đẩy. Còn thông báo chưa đọc của cùng bài thì gộp vào, không dồn hàng chục dòng."""
    joined = select(PostComment.user_id).where(
        PostComment.post_id == post.id, PostComment.deleted_at.is_(None)
    )
    stmt = select(User.id).where(
        User.status == UserStatus.ACTIVE,
        User.id != actor.id,
        (User.id == post.author_id) | User.id.in_(joined),
    )
    targets = list((await db.execute(stmt)).scalars())
    if not targets:
        return
    unread_stmt = (
        select(Notification)
        .where(
            Notification.user_id.in_(targets),
            Notification.type == "post.commented",
            Notification.ref_id == post.id,
            Notification.read_at.is_(None),
        )
        .with_for_update()
    )
    unread = {n.user_id: n for n in (await db.execute(unread_stmt)).scalars()}
    for user_id in targets:
        note = unread.get(user_id)
        people = [x for x in (note.data.get("actor_ids", []) if note else []) if x != str(actor.id)]
        people = [*people, str(actor.id)][-100:]
        data = {
            "actor_name": actor.full_name,
            "actor_ids": people,
            "others": len(people) - 1,
            "title": post.title,
            "own_post": user_id == post.author_id,
        }
        if note:
            note.data = data
            note.created_at = utcnow()
        else:
            db.add(
                Notification(
                    user_id=user_id,
                    type="post.commented",
                    ref_type="post",
                    ref_id=post.id,
                    data=data,
                )
            )
    if post.author_id in targets:
        msg = push.message(
            title=f"{actor.full_name} bình luận bài của bạn",
            body=comment.body,
            url=f"/news/{post.id}#binh-luan",
            tag=f"comment-{post.id}",
        )
        await push.to_user(db, post.author_id, msg)
