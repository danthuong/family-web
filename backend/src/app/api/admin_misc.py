"""Cài đặt dòng họ & nhật ký hoạt động (admin)."""

import uuid
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import aliased

from app.api.clan import ClanOut, clan_out
from app.api.deps import DB, Admin, client_ip
from app.core.normalize import LineText, OptPersonName, Phone, normalize_place, opt
from app.models import AuditLog, ClanSettings, ParentChild, Person, Union, User
from app.schemas.auth import StrictModel
from app.services.apply import regenerate, restore_relations, undo_merge_fill
from app.services.audit import audit
from app.services.notify import notify_admins

router = APIRouter(tags=["admin"])


class ClanIn(StrictModel):
    name: Annotated[str, Field(min_length=1, max_length=200)]
    intro_md: Annotated[str, Field(max_length=20000)] | None = None
    ancestral_hall_address: Annotated[
        Annotated[str, Field(max_length=500)] | None, AfterValidator(opt(normalize_place))
    ] = None
    tagline: LineText = None
    origin_place: Annotated[
        Annotated[str, Field(max_length=500)] | None, AfterValidator(opt(normalize_place))
    ] = None
    ancestor_memorial: LineText = None
    contact_name: OptPersonName = None
    contact_phone: Phone = None


@router.put("/clan")
async def update_clan(body: ClanIn, request: Request, auth: Admin, db: DB) -> ClanOut:
    clan = await db.get(ClanSettings, 1, with_for_update=True)
    before = None
    if clan is None:
        clan = ClanSettings(id=1, **body.model_dump())
        db.add(clan)
    else:
        before = {k: getattr(clan, k) for k in ClanIn.model_fields}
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
    target_name: str | None = None  # tên hiện tại của người/tài khoản được tác động
    request_id: str | None
    before: dict[str, Any] | None
    after: dict[str, Any] | None
    ip: str | None
    at: datetime


class ActivityPage(BaseModel):
    items: list[ActivityItem]
    next_before_id: int | None


async def _target_names(db: DB, logs: list[AuditLog]) -> dict[tuple[str, str], str]:
    """Tra tên người/tài khoản cho một trang nhật ký (gồm cả hồ sơ đã xoá)."""
    ids: dict[str, set[uuid.UUID]] = {"person": set(), "user": set()}
    for log in logs:
        if log.entity in ids and log.entity_id:
            try:
                ids[log.entity].add(uuid.UUID(log.entity_id))
            except ValueError:
                continue
    out: dict[tuple[str, str], str] = {}
    for entity, model in (("person", Person), ("user", User)):
        if ids[entity]:
            rows = await db.execute(
                select(model.id, model.full_name).where(model.id.in_(ids[entity]))
            )
            out.update({(entity, str(i)): n for i, n in rows.all()})
    return out


@router.get("/activity")
async def activity(
    db: DB,
    entity: Annotated[str | None, Query(max_length=40)] = None,
    before_id: Annotated[int | None, Query(ge=1, le=2**63 - 1)] = None,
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
    names = await _target_names(db, [log for log, _ in rows])
    items = [
        ActivityItem(
            id=log.id,
            action=log.action,
            actor_name=name,
            entity=log.entity,
            entity_id=log.entity_id,
            target_name=names.get((log.entity, log.entity_id or "")),
            request_id=str(log.request_id) if log.request_id else None,
            before=log.before,
            after=log.after,
            ip=log.ip,
            at=log.at,
        )
        for log, name in rows
    ]
    return ActivityPage(items=items, next_before_id=items[-1].id if len(items) == limit else None)


# ---------- Hồ sơ đã xoá / đã gộp: xem & khôi phục ----------


class DeletedPersonOut(BaseModel):
    id: uuid.UUID
    full_name: str
    birth_y: int | None
    generation: int | None
    deleted_at: datetime
    merged_into_id: uuid.UUID | None
    merged_into_name: str | None
    reason: str | None
    by_name: str | None


async def _last_removal(db: DB, person_id: uuid.UUID) -> AuditLog | None:
    return (
        await db.execute(
            select(AuditLog)
            .where(
                AuditLog.entity == "person",
                AuditLog.entity_id == str(person_id),
                AuditLog.action.in_(("person.deleted", "person.merged")),
            )
            .order_by(AuditLog.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


@router.get("/people/deleted")
async def deleted_people(
    db: DB, limit: Annotated[int, Query(ge=1, le=200)] = 100
) -> list[DeletedPersonOut]:
    Target = aliased(Person)
    rows = (
        await db.execute(
            select(Person, Target.full_name)
            .outerjoin(Target, Target.id == Person.merged_into_id)
            .where(Person.deleted_at.is_not(None))
            .order_by(Person.deleted_at.desc())
            .limit(limit)
        )
    ).all()
    out = []
    for p, merged_name in rows:
        log = await _last_removal(db, p.id)
        actor = await db.get(User, log.actor_id) if log and log.actor_id else None
        out.append(
            DeletedPersonOut(
                id=p.id,
                full_name=p.full_name,
                birth_y=p.birth_y,
                generation=p.generation,
                deleted_at=p.deleted_at,  # type: ignore[arg-type]
                merged_into_id=p.merged_into_id,
                merged_into_name=merged_name,
                reason=(log.after or {}).get("reason") if log else None,
                by_name=actor.full_name if actor else None,
            )
        )
    return out


def _legacy_relations(before: dict[str, Any]) -> dict[str, list]:
    """Nhật ký cũ chỉ lưu danh sách id cha mẹ / vợ chồng."""
    if "relations" in before:
        return before["relations"]
    return {
        "parents": [{"id": i, "kind": "biological"} for i in before.get("parents", [])],
        "children": [],
        "unions": [{"id": i} for i in before.get("spouses", [])],
    }


@router.post("/people/{person_id}/restore")
async def restore_person(
    person_id: uuid.UUID, request: Request, auth: Admin, db: DB
) -> dict[str, Any]:
    """Khôi phục hồ sơ đã xoá hoặc đã bị gộp, kèm các quan hệ cũ (nếu người kia còn)."""
    person = await db.get(Person, person_id, with_for_update=True)
    if person is None or person.deleted_at is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không có hồ sơ đã xoá này.")
    log = await _last_removal(db, person.id)
    rec = _legacy_relations(log.before or {}) if log else {}
    removed_from_keep: list[dict[str, str]] = []
    reverted: list[str] = []
    if log and log.action == "person.merged" and person.merged_into_id:
        # Gỡ các quan hệ đã được chuyển sang hồ sơ giữ lại khi gộp.
        for rel in (log.after or {}).get("moved", []):
            if rel["type"] == "parent_child":
                res = await db.execute(
                    delete(ParentChild).where(
                        ParentChild.parent_id == uuid.UUID(rel["parent_id"]),
                        ParentChild.child_id == uuid.UUID(rel["child_id"]),
                    )
                )
            else:
                a, b = uuid.UUID(rel["partner_a_id"]), uuid.UUID(rel["partner_b_id"])
                res = await db.execute(
                    delete(Union).where(
                        or_(
                            (Union.partner_a_id == a) & (Union.partner_b_id == b),
                            (Union.partner_a_id == b) & (Union.partner_b_id == a),
                        )
                    )
                )
            if res.rowcount:  # type: ignore[attr-defined]
                removed_from_keep.append(rel)
        merged_keep = await db.get(Person, person.merged_into_id, with_for_update=True)
        if merged_keep is not None and merged_keep.deleted_at is None:
            reverted = await undo_merge_fill(db, merged_keep, log.before or {}, log.after or {})
    keep_id = person.merged_into_id
    person.deleted_at = None
    person.merged_into_id = None
    await db.flush()
    created = await restore_relations(db, person.id, rec)
    await regenerate(db, person)
    if keep_id:
        keep = await db.get(Person, keep_id)
        if keep is not None:
            await regenerate(db, keep)
    audit(
        db,
        action="person.restored",
        entity="person",
        entity_id=person.id,
        actor_id=auth.user.id,
        after={
            "relations": created,
            "removed_from_merged": removed_from_keep,
            "reverted_on_merged": reverted,
        },
        ip=client_ip(request),
    )
    await notify_admins(
        db,
        type="person.restored",
        ref_type="person",
        ref_id=person.id,
        exclude_user_id=auth.user.id,
        data={"actor_name": auth.user.full_name, "target_name": person.full_name},
    )
    await db.commit()
    return {"id": str(person.id), "relations_restored": len(created)}
