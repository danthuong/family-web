from typing import Annotated, Any

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select, update

from app.api.deps import DB, Member
from app.db.base import utcnow
from app.models import Notification

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(BaseModel):
    id: str
    type: str
    ref_type: str | None
    ref_id: str | None
    data: dict[str, Any]
    read: bool
    created_at: str


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    unread: int


@router.get("")
async def list_notifications(
    auth: Member, db: DB, limit: Annotated[int, Query(ge=1, le=100)] = 30
) -> NotificationPage:
    mine = Notification.user_id == auth.user.id
    rows = (
        await db.execute(
            select(Notification).where(mine).order_by(Notification.created_at.desc()).limit(limit)
        )
    ).scalars()
    unread = (
        await db.execute(
            select(func.count())
            .select_from(Notification)
            .where(mine, Notification.read_at.is_(None))
        )
    ).scalar_one()
    return NotificationPage(
        items=[
            NotificationOut(
                id=str(n.id),
                type=n.type,
                ref_type=n.ref_type,
                ref_id=str(n.ref_id) if n.ref_id else None,
                data=n.data,
                read=n.read_at is not None,
                created_at=n.created_at.isoformat(),
            )
            for n in rows
        ],
        unread=unread,
    )


@router.post("/read-all")
async def read_all(auth: Member, db: DB) -> dict[str, int]:
    result = await db.execute(
        update(Notification)
        .where(Notification.user_id == auth.user.id, Notification.read_at.is_(None))
        .values(read_at=utcnow())
    )
    await db.commit()
    return {"updated": result.rowcount}
