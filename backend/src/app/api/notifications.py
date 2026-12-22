from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update

from app.api.deps import DB, Member
from app.db.base import utcnow
from app.models import Notification, PushSubscription
from app.schemas.push import PushConfigOut, PushEndpointIn, PushSubscribeIn
from app.services import push, rate_limit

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


# ---------- Thông báo đẩy tới điện thoại / máy tính ----------


@router.get("/push")
async def push_config() -> PushConfigOut:
    return PushConfigOut(public_key=push.public_key())


@router.post("/push/subscribe", status_code=status.HTTP_204_NO_CONTENT)
async def push_subscribe(body: PushSubscribeIn, request: Request, auth: Member, db: DB) -> None:
    """Bật thông báo trên thiết bị này. Gọi lại nhiều lần cũng chỉ lưu một bản."""
    await rate_limit.enforce(db, f"push_sub:user:{auth.user.id}", limit=60, window_seconds=3600)
    if push.public_key() is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Máy chủ chưa bật thông báo đẩy."
        )
    await push.save(
        db,
        auth.session,
        endpoint=body.endpoint,
        p256dh=body.p256dh,
        auth=body.auth,
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()


@router.post("/push/unsubscribe", status_code=status.HTTP_204_NO_CONTENT)
async def push_unsubscribe(body: PushEndpointIn, auth: Member, db: DB) -> None:
    await db.execute(
        delete(PushSubscription).where(
            PushSubscription.user_id == auth.user.id, PushSubscription.endpoint == body.endpoint
        )
    )
    await db.commit()


@router.post("/push/test", status_code=status.HTTP_202_ACCEPTED)
async def push_test(body: PushEndpointIn, auth: Member, db: DB) -> None:
    """Gửi thử một thông báo tới chính thiết bị này."""
    await rate_limit.enforce(db, f"push_test:user:{auth.user.id}", limit=10, window_seconds=3600)
    msg = push.message(
        "Gia phả dòng họ", "Thông báo đã bật. Có bản tin mới bạn sẽ thấy ở đây.", "/news", "test"
    )
    if not await push.to_device(db, auth.user, body.endpoint, msg):
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, detail="Thiết bị này chưa bật thông báo. Hãy bật lại."
        )
    await db.commit()
