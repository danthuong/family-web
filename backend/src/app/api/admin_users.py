"""Quản trị tài khoản: duyệt, từ chối, khoá, mở lại. Router được gắn require_admin ở main.py."""

import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import Select, String, cast, func, or_, select
from sqlalchemy.orm import aliased

from app.api.deps import DB, Admin, client_ip
from app.db.base import utcnow
from app.models import AuditLog, User
from app.models.enums import UserRole, UserStatus
from app.schemas.admin import (
    ActivityOut,
    AdminUserOut,
    AdminUserPage,
    UserActionIn,
    UserCounts,
    UserFilter,
)
from app.services.audit import audit
from app.services.jobs import enqueue_email
from app.services.notify import notify_admins
from app.services.sessions import revoke_all

router = APIRouter(prefix="/users", tags=["admin"])

# Các hành động quản trị tài khoản hiển thị trong "Hoạt động gần đây".
USER_ACTIONS = (
    "user.approved",
    "user.reactivated",
    "user.rejected",
    "user.suspended",
    "user.admin_created_cli",
)

Approver = aliased(User)


def _filter(stmt: Select, f: UserFilter) -> Select:
    if f == UserFilter.PENDING:
        return stmt.where(User.status == UserStatus.PENDING, User.email_verified_at.is_not(None))
    if f == UserFilter.UNVERIFIED:
        return stmt.where(User.status == UserStatus.PENDING, User.email_verified_at.is_(None))
    return stmt.where(User.status == UserStatus(f.value))


def _out(user: User, approver_name: str | None) -> AdminUserOut:
    return AdminUserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        status=user.status,
        email_verified=user.email_verified_at is not None,
        claim_note=user.claim_note,
        created_at=user.created_at,
        approved_at=user.approved_at,
        approved_by_name=approver_name,
        last_login_at=user.last_login_at,
    )


@router.get("")
async def list_users(
    db: DB,
    filter: UserFilter = UserFilter.PENDING,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AdminUserPage:
    base = _filter(select(User), filter)
    if q:
        term = f"%{q.strip()}%"
        base = base.where(or_(User.email.ilike(term), User.full_name.ilike(term)))
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = await db.execute(
        base.add_columns(Approver.full_name)
        .outerjoin(Approver, Approver.id == User.approved_by)
        .order_by(User.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    return AdminUserPage(items=[_out(u, name) for u, name in rows], total=total)


@router.get("/counts")
async def user_counts(db: DB) -> UserCounts:
    counts = {}
    for f in UserFilter:
        stmt = _filter(select(func.count()).select_from(User), f)
        counts[f.value] = (await db.execute(stmt)).scalar_one()
    return UserCounts(**counts)


@router.get("/activity")
async def activity(db: DB, limit: Annotated[int, Query(ge=1, le=100)] = 30) -> list[ActivityOut]:
    Actor, Target = aliased(User), aliased(User)
    rows = await db.execute(
        select(AuditLog, Actor.full_name, Target.full_name, Target.email)
        .outerjoin(Actor, Actor.id == AuditLog.actor_id)
        .outerjoin(Target, cast(Target.id, String) == AuditLog.entity_id)
        .where(AuditLog.action.in_(USER_ACTIONS))
        .order_by(AuditLog.id.desc())
        .limit(limit)
    )
    return [
        ActivityOut(
            id=log.id,
            action=log.action,
            actor_name=actor,
            target_name=target,
            target_email=email,
            note=(log.after or {}).get("note"),
            at=log.at,
        )
        for log, actor, target, email in rows
    ]


async def _load_target(db: DB, user_id: uuid.UUID, auth: Admin) -> User:
    user = await db.get(User, user_id, with_for_update=True)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy tài khoản.")
    if user.id == auth.user.id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Không thể thao tác trên tài khoản của chính mình."
        )
    return user


async def _record(
    db: DB,
    request: Request,
    auth: Admin,
    user: User,
    action: str,
    before: UserStatus,
    note: str | None,
) -> AdminUserOut:
    """Ghi nhật ký + báo các admin khác, rồi commit."""
    audit(
        db,
        action=action,
        entity="user",
        entity_id=user.id,
        actor_id=auth.user.id,
        before={"status": before.value},
        after={"status": user.status.value, "note": note},
        ip=client_ip(request),
    )
    await notify_admins(
        db,
        type=action,
        ref_type="user",
        ref_id=user.id,
        exclude_user_id=auth.user.id,
        data={
            "actor_name": auth.user.full_name,
            "target_name": user.full_name,
            "target_email": user.email,
            "note": note,
        },
    )
    await db.commit()
    approver = await db.get(User, user.approved_by) if user.approved_by else None
    return _out(user, approver.full_name if approver else None)


@router.post("/{user_id}/approve")
async def approve(
    user_id: uuid.UUID, body: UserActionIn, request: Request, auth: Admin, db: DB
) -> AdminUserOut:
    """Duyệt tài khoản chờ, hoặc mở lại tài khoản đã bị từ chối / khoá."""
    user = await _load_target(db, user_id, auth)
    if user.status == UserStatus.ACTIVE:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Tài khoản đang hoạt động rồi.")
    if user.email_verified_at is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Người dùng chưa xác thực email nên chưa thể duyệt.",
        )
    before = user.status
    user.status = UserStatus.ACTIVE
    user.approved_by = auth.user.id
    user.approved_at = utcnow()
    action = "user.approved" if before == UserStatus.PENDING else "user.reactivated"
    enqueue_email(db, user.email, "account_approved", full_name=user.full_name)
    return await _record(db, request, auth, user, action, before, body.note)


@router.post("/{user_id}/reject")
async def reject(
    user_id: uuid.UUID, body: UserActionIn, request: Request, auth: Admin, db: DB
) -> AdminUserOut:
    user = await _load_target(db, user_id, auth)
    if user.status != UserStatus.PENDING:
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Chỉ từ chối được tài khoản đang chờ duyệt."
        )
    before = user.status
    user.status = UserStatus.REJECTED
    await revoke_all(db, user.id)
    if user.email_verified_at is not None:
        enqueue_email(db, user.email, "account_rejected", full_name=user.full_name, note=body.note)
    return await _record(db, request, auth, user, "user.rejected", before, body.note)


@router.post("/{user_id}/suspend")
async def suspend(
    user_id: uuid.UUID, body: UserActionIn, request: Request, auth: Admin, db: DB
) -> AdminUserOut:
    user = await _load_target(db, user_id, auth)
    if user.status != UserStatus.ACTIVE:
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Chỉ khoá được tài khoản đang hoạt động."
        )
    if user.role == UserRole.ADMIN:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Không thể khoá tài khoản quản trị. Hãy thu quyền admin trước.",
        )
    before = user.status
    user.status = UserStatus.SUSPENDED
    await revoke_all(db, user.id)  # đăng xuất ngay trên mọi thiết bị
    return await _record(db, request, auth, user, "user.suspended", before, body.note)
