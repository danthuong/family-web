"""Quản trị tài khoản: duyệt, từ chối, khoá, mở lại. Router được gắn require_admin ở main.py."""

import secrets
import uuid
from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import Select, String, cast, func, or_, select, update
from sqlalchemy.orm import aliased

from app.api.deps import DB, Admin, client_ip
from app.core.security import hash_password_async, new_token, verify_password_async
from app.db.base import utcnow
from app.models import AuditLog, AuthToken, Notification, Person, User
from app.models.enums import TokenPurpose, UserRole, UserStatus
from app.schemas.admin import (
    ActivityOut,
    AdminUserOut,
    AdminUserPage,
    InviteIn,
    LinkPersonIn,
    ReauthIn,
    RoleIn,
    UserActionIn,
    UserCounts,
    UserFilter,
)
from app.services import people, rate_limit, totp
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
    "user.invited",
    "user.person_linked",
    "user.role_changed",
    "user.totp_reset",
)

Approver = aliased(User)


def _filter(stmt: Select, f: UserFilter) -> Select:
    if f == UserFilter.PENDING:
        return stmt.where(User.status == UserStatus.PENDING, User.email_verified_at.is_not(None))
    if f == UserFilter.UNVERIFIED:
        return stmt.where(User.status == UserStatus.PENDING, User.email_verified_at.is_(None))
    if f == UserFilter.ACTIVE:
        return stmt.where(User.status == UserStatus.ACTIVE, User.email_verified_at.is_not(None))
    if f == UserFilter.INVITED:
        return stmt.where(User.status == UserStatus.ACTIVE, User.email_verified_at.is_(None))
    return stmt.where(User.status == UserStatus(f.value))


def _out(user: User, approver_name: str | None, person_name: str | None = None) -> AdminUserOut:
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
        person_id=user.person_id,
        person_name=person_name,
        totp_enabled=user.totp_enabled_at is not None,
        invited=user.status == UserStatus.ACTIVE and user.email_verified_at is None,
    )


async def _full_out(db: DB, user: User) -> AdminUserOut:
    approver = await db.get(User, user.approved_by) if user.approved_by else None
    person = await db.get(Person, user.person_id) if user.person_id else None
    return _out(
        user, approver.full_name if approver else None, person.full_name if person else None
    )


@router.get("")
async def list_users(
    db: DB,
    filter: UserFilter = UserFilter.PENDING,
    q: Annotated[str | None, Query(max_length=100)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> AdminUserPage:
    base = _filter(select(User), filter)
    if q:
        # autoescape: "%" và "_" người dùng gõ là ký tự thường, không phải ký tự đại diện của LIKE.
        term = q.strip()
        base = base.where(
            or_(
                User.email.icontains(term, autoescape=True),
                User.full_name.icontains(term, autoescape=True),
            )
        )
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    rows = await db.execute(
        base.add_columns(Approver.full_name, Person.full_name)
        .outerjoin(Approver, Approver.id == User.approved_by)
        .outerjoin(Person, Person.id == User.person_id)
        .order_by(User.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    return AdminUserPage(items=[_out(u, a, p) for u, a, p in rows], total=total)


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
    return await _full_out(db, user)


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


async def _reauth_admin(db: DB, auth: Admin, password: str) -> None:
    await rate_limit.enforce(db, f"reauth:user:{auth.user.id}", limit=10, window_seconds=3600)
    ok, _ = await verify_password_async(password, auth.user.password_hash)
    if not ok:
        await db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mật khẩu của bạn không đúng.")


async def _log(
    db: DB,
    request: Request,
    auth: Admin,
    user: User,
    action: str,
    before: dict[str, Any],
    after: dict[str, Any],
    note: str | None = None,
) -> None:
    audit(
        db,
        action=action,
        entity="user",
        entity_id=user.id,
        actor_id=auth.user.id,
        before=before,
        after=after,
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


@router.post("/{user_id}/link-person")
async def link_person(
    user_id: uuid.UUID, body: LinkPersonIn, request: Request, auth: Admin, db: DB
) -> AdminUserOut:
    """Gắn tài khoản với đúng người trong cây (hoặc gỡ). Làm được cả với tài khoản của mình."""
    user = await db.get(User, user_id, with_for_update=True)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy tài khoản.")
    before = {"person_id": str(user.person_id) if user.person_id else None}
    person_name = None
    if body.person_id is not None:
        person = await people.get_person(db, body.person_id)
        if person is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")
        other = (
            await db.execute(select(User).where(User.person_id == person.id, User.id != user.id))
        ).scalar_one_or_none()
        if other is not None:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"Hồ sơ này đã gắn với tài khoản {other.full_name} ({other.email}).",
            )
        person_name = person.full_name
    user.person_id = body.person_id
    await _log(
        db,
        request,
        auth,
        user,
        "user.person_linked",
        before,
        {"person_id": str(body.person_id) if body.person_id else None},
        note=f"gắn với hồ sơ {person_name}" if person_name else "gỡ liên kết hồ sơ",
    )
    await db.commit()
    return await _full_out(db, user)


@router.post("/{user_id}/role")
async def change_role(
    user_id: uuid.UUID, body: RoleIn, request: Request, auth: Admin, db: DB
) -> AdminUserOut:
    """Cấp / thu quyền admin. Phải nhập lại mật khẩu; không tự thao tác trên chính mình."""
    user = await _load_target(db, user_id, auth)
    await _reauth_admin(db, auth, body.password)
    if user.role == body.role:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Tài khoản đã có vai trò này.")
    if body.role == UserRole.ADMIN and not user.is_member:
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Chỉ cấp quyền admin cho thành viên đang hoạt động."
        )
    if body.role != UserRole.ADMIN:
        remaining = (
            await db.execute(
                select(func.count())
                .select_from(User)
                .where(
                    User.role == UserRole.ADMIN,
                    User.status == UserStatus.ACTIVE,
                    User.id != user.id,
                )
            )
        ).scalar_one()
        if remaining == 0:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Phải còn ít nhất một admin.")
    before = {"role": user.role.value}
    user.role = body.role
    if body.role == UserRole.ADMIN:
        note = "cấp quyền quản trị"
    else:
        note = "thu quyền quản trị"
        await revoke_all(db, user.id)  # buộc đăng nhập lại với quyền mới
    await _log(
        db, request, auth, user, "user.role_changed", before, {"role": body.role.value}, note
    )
    db.add(
        Notification(
            user_id=user.id,
            type="user.role_changed",
            ref_type="user",
            ref_id=user.id,
            data={"actor_name": auth.user.full_name, "role": body.role.value, "note": note},
        )
    )
    await db.commit()
    return await _full_out(db, user)


@router.post("/{user_id}/reset-2fa")
async def reset_2fa(
    user_id: uuid.UUID, body: ReauthIn, request: Request, auth: Admin, db: DB
) -> AdminUserOut:
    """Cho người mất điện thoại: tắt 2FA để họ thiết lập lại. Đăng xuất họ khỏi mọi thiết bị."""
    user = await _load_target(db, user_id, auth)
    await _reauth_admin(db, auth, body.password)
    if user.totp_enabled_at is None and not user.totp_secret_enc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Tài khoản chưa bật 2FA.")
    totp.disable(user)
    await revoke_all(db, user.id)
    enqueue_email(
        db,
        user.email,
        "security_notice",
        full_name=user.full_name,
        message=f"{auth.user.full_name} đã đặt lại xác thực 2 lớp cho tài khoản của bạn. "
        "Lần đăng nhập tới, hãy thiết lập lại trong mục Tài khoản.",
    )
    await _log(db, request, auth, user, "user.totp_reset", {}, {}, "đặt lại 2FA")
    await db.commit()
    return await _full_out(db, user)


INVITE_TTL = timedelta(days=7)


async def _send_invite(db: DB, user: User, inviter: User) -> None:
    await db.execute(
        update(AuthToken)
        .where(
            AuthToken.user_id == user.id,
            AuthToken.purpose == TokenPurpose.INVITE,
            AuthToken.used_at.is_(None),
        )
        .values(used_at=utcnow())
    )
    raw, token_hash = new_token()
    db.add(
        AuthToken(
            user_id=user.id,
            purpose=TokenPurpose.INVITE,
            token_hash=token_hash,
            expires_at=utcnow() + INVITE_TTL,
        )
    )
    enqueue_email(
        db,
        user.email,
        "invite",
        full_name=user.full_name,
        inviter_name=inviter.full_name,
        token=raw,
    )


@router.post("/invite", status_code=status.HTTP_201_CREATED)
async def invite(body: InviteIn, request: Request, auth: Admin, db: DB) -> AdminUserOut:
    """Mời một người trong họ: tài khoản được duyệt sẵn, họ chỉ cần đặt mật khẩu qua link email."""
    await rate_limit.enforce(db, f"invite:admin:{auth.user.id}", limit=50, window_seconds=86400)
    # Mật khẩu ngẫu nhiên không ai biết → không đăng nhập được cho tới khi nhận lời mời.
    password_hash = await hash_password_async(secrets.token_urlsafe(32))
    email = body.email.lower()
    if (await db.execute(select(User).where(User.email == email))).scalar_one_or_none():
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email này đã có tài khoản.")
    if body.person_id is not None:
        if await people.get_person(db, body.person_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")
        taken = (
            await db.execute(select(User.id).where(User.person_id == body.person_id))
        ).scalar_one_or_none()
        if taken:
            raise HTTPException(
                status.HTTP_409_CONFLICT, detail="Hồ sơ này đã gắn với tài khoản khác."
            )
    user = User(
        email=email,
        full_name=body.full_name.strip(),
        password_hash=password_hash,
        status=UserStatus.ACTIVE,
        approved_by=auth.user.id,
        approved_at=utcnow(),
        person_id=body.person_id,
    )
    db.add(user)
    await db.flush()
    await _send_invite(db, user, auth.user)
    await _log(db, request, auth, user, "user.invited", {}, {"email": email}, "gửi lời mời")
    await db.commit()
    return await _full_out(db, user)


@router.post("/{user_id}/resend-invite")
async def resend_invite(user_id: uuid.UUID, auth: Admin, db: DB) -> AdminUserOut:
    user = await _load_target(db, user_id, auth)
    if not (user.status == UserStatus.ACTIVE and user.email_verified_at is None):
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Tài khoản này không ở trạng thái chờ nhận lời mời."
        )
    await rate_limit.enforce(db, f"invite_resend:{user.id}", limit=5, window_seconds=86400)
    await _send_invite(db, user, auth.user)
    await db.commit()
    return await _full_out(db, user)
