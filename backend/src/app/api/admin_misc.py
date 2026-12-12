"""Cài đặt dòng họ & nhật ký hoạt động (admin)."""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import aliased

from app.api.clan import ClanOut, clan_out
from app.api.deps import DB, Admin, client_ip
from app.models import AuditLog, ClanSettings, User
from app.schemas.auth import StrictModel
from app.services.audit import audit
from app.services.notify import notify_admins

router = APIRouter(tags=["admin"])


class ClanIn(StrictModel):
    name: Annotated[str, Field(min_length=1, max_length=200)]
    intro_md: Annotated[str, Field(max_length=20000)] | None = None
    ancestral_hall_address: Annotated[str, Field(max_length=500)] | None = None


@router.put("/clan")
async def update_clan(body: ClanIn, request: Request, auth: Admin, db: DB) -> ClanOut:
    clan = await db.get(ClanSettings, 1, with_for_update=True)
    before = None
    if clan is None:
        clan = ClanSettings(id=1, **body.model_dump())
        db.add(clan)
    else:
        before = {
            "name": clan.name,
            "intro_md": clan.intro_md,
            "ancestral_hall_address": clan.ancestral_hall_address,
        }
        for k, v in body.model_dump().items():
            setattr(clan, k, v)
    audit(
        db,
        action="clan.updated",
        entity="clan",
        entity_id="1",
        actor_id=auth.user.id,
        before=before,
        after=body.model_dump(),
        ip=client_ip(request),
    )
    await notify_admins(
        db,
        type="clan.updated",
        ref_type="clan",
        ref_id=auth.user.id,
        exclude_user_id=auth.user.id,
        data={"actor_name": auth.user.full_name},
    )
    await db.commit()
    return await clan_out(db)


class ActivityItem(BaseModel):
    id: int
    action: str
    actor_name: str | None
    entity: str
    entity_id: str | None
    request_id: str | None
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    ip: str | None
    at: datetime


class ActivityPage(BaseModel):
    items: list[ActivityItem]
    next_before_id: int | None


@router.get("/activity")
async def activity(
    db: DB,
    entity: Annotated[str | None, Query(max_length=40)] = None,
    before_id: int | None = None,
    auth: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> ActivityPage:
    """Nhật ký (chỉ đọc), phân trang theo id giảm dần.

    Mặc định chỉ các thay đổi; `auth=true` để xem riêng đăng nhập/mật khẩu (nhiều, dễ lấn át).
    """
    Actor = aliased(User)
    stmt = select(AuditLog, Actor.full_name).outerjoin(Actor, Actor.id == AuditLog.actor_id)
    is_auth = AuditLog.action.like("auth.%")
    stmt = stmt.where(is_auth if auth else ~is_auth)
    if entity:
        stmt = stmt.where(AuditLog.entity == entity)
    if before_id:
        stmt = stmt.where(AuditLog.id < before_id)
    rows = (await db.execute(stmt.order_by(AuditLog.id.desc()).limit(limit))).all()
    items = [
        ActivityItem(
            id=log.id,
            action=log.action,
            actor_name=name,
            entity=log.entity,
            entity_id=log.entity_id,
            request_id=str(log.request_id) if log.request_id else None,
            before=log.before,
            after=log.after,
            ip=log.ip,
            at=log.at,
        )
        for log, name in rows
    ]
    return ActivityPage(items=items, next_before_id=items[-1].id if len(items) == limit else None)
