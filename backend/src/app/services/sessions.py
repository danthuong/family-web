import uuid
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import hash_token, new_token
from app.db.base import utcnow
from app.models import User, UserSession

_TOUCH_INTERVAL = timedelta(minutes=5)


async def create_session(
    db: AsyncSession, user: User, *, ip: str | None, user_agent: str | None
) -> str:
    """Tạo phiên mới, trả về token gốc để đặt vào cookie (DB chỉ lưu hash)."""
    raw, token_hash = new_token()
    now = utcnow()
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=token_hash,
            last_seen_at=now,
            expires_at=now + timedelta(days=get_settings().session_absolute_days),
            ip=ip,
            user_agent=(user_agent or "")[:400] or None,
        )
    )
    return raw


async def resolve_session(db: AsyncSession, raw: str) -> tuple[UserSession, User] | None:
    if not raw or len(raw) > 100:
        return None
    row = (
        await db.execute(
            select(UserSession, User)
            .join(User, User.id == UserSession.user_id)
            .where(UserSession.token_hash == hash_token(raw))
        )
    ).first()
    if row is None:
        return None
    session, user = row
    now = utcnow()
    idle_limit = timedelta(days=get_settings().session_idle_days)
    if session.expires_at <= now or session.last_seen_at + idle_limit <= now:
        await db.delete(session)
        await db.commit()
        return None
    if now - session.last_seen_at > _TOUCH_INTERVAL:
        session.last_seen_at = now
        await db.commit()
    return session, user


async def revoke_all(
    db: AsyncSession, user_id: uuid.UUID, *, except_id: uuid.UUID | None = None
) -> None:
    stmt = delete(UserSession).where(UserSession.user_id == user_id)
    if except_id is not None:
        stmt = stmt.where(UserSession.id != except_id)
    await db.execute(stmt)
