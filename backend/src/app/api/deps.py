"""Dependency xác thực & phân quyền.

Quy tắc: router dữ liệu được gắn `require_member` (hoặc `require_admin`) ở cấp router,
nên endpoint mới thêm vào sẽ mặc định bị chặn. Test `test_route_protection` kiểm tra điều này.
"""

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import get_db
from app.models import User, UserSession
from app.models.enums import UserRole, UserStatus
from app.services.sessions import resolve_session

DB = Annotated[AsyncSession, Depends(get_db)]


def client_ip(request: Request) -> str | None:
    header = get_settings().client_ip_header
    if header and (value := request.headers.get(header)):
        return value.split(",")[0].strip()[:45]
    return request.client.host if request.client else None


@dataclass
class AuthContext:
    session: UserSession
    user: User


async def optional_auth(request: Request, db: DB) -> AuthContext | None:
    raw = request.cookies.get(get_settings().session_cookie_name)
    if not raw:
        return None
    resolved = await resolve_session(db, raw)
    return AuthContext(*resolved) if resolved else None


async def require_session(
    auth: Annotated[AuthContext | None, Depends(optional_auth)],
) -> AuthContext:
    """Đã đăng nhập (kể cả tài khoản chưa xác thực email / chưa được duyệt)."""
    if auth is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Bạn cần đăng nhập.")
    return auth


async def require_member(auth: Annotated[AuthContext, Depends(require_session)]) -> AuthContext:
    """Member đã xác thực email và đã được admin duyệt — điều kiện để xem bất kỳ dữ liệu nào."""
    if not auth.user.is_member:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa được duyệt.",
        )
    return auth


MFA_SETUP_REQUIRED = "mfa_setup_required"


async def require_admin(auth: Annotated[AuthContext, Depends(require_member)]) -> AuthContext:
    """Admin bắt buộc đã bật 2FA.

    Khi bật 2FA mọi phiên khác bị thu hồi, và từ đó đăng nhập luôn phải qua mã 6 số,
    nên mọi phiên còn sống của admin đã bật 2FA đều là phiên đã qua bước 2FA.
    """
    if auth.user.role != UserRole.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Chỉ dành cho quản trị viên.")
    if auth.user.totp_enabled_at is None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail={
                "code": MFA_SETUP_REQUIRED,
                "message": "Quản trị viên cần bật xác thực 2 lớp trước khi dùng trang quản trị.",
            },
        )
    return auth


READ_LIMIT = 600  # lượt đọc / 10 phút / tài khoản — người dùng bình thường không bao giờ chạm tới
READ_WINDOW = 600
READ_SUSPEND_FACTOR = 3  # vượt gấp 3 lần → tự khoá tài khoản


async def read_quota(
    request: Request, auth: Annotated[AuthContext, Depends(require_member)], db: DB
) -> None:
    """Chống cào dữ liệu bằng tài khoản thật: vượt ngưỡng → 429 + báo admin; vượt xa → tự khoá."""
    from app.services import rate_limit
    from app.services.audit import audit
    from app.services.notify import notify_admins
    from app.services.sessions import revoke_all

    user = auth.user
    count = await rate_limit.count_hit(db, f"read:user:{user.id}", window_seconds=READ_WINDOW)
    if count <= READ_LIMIT:
        return
    data = {"target_name": user.full_name, "target_email": user.email, "count": count}
    if count == READ_LIMIT + 1:
        audit(
            db,
            action="security.read_rate_exceeded",
            entity="user",
            entity_id=user.id,
            actor_id=user.id,
            ip=client_ip(request),
            after={"count": count},
        )
        await notify_admins(
            db, type="security.read_rate_exceeded", ref_type="user", ref_id=user.id, data=data
        )
        await db.commit()
    elif count > READ_LIMIT * READ_SUSPEND_FACTOR and user.role != UserRole.ADMIN:
        user.status = UserStatus.SUSPENDED
        await revoke_all(db, user.id)
        audit(
            db,
            action="security.auto_suspended",
            entity="user",
            entity_id=user.id,
            ip=client_ip(request),
            after={"count": count, "status": "suspended"},
        )
        await notify_admins(
            db,
            type="security.auto_suspended",
            ref_type="user",
            ref_id=user.id,
            data=data,
            email_template="security_alert",
        )
        await db.commit()
    raise HTTPException(
        status.HTTP_429_TOO_MANY_REQUESTS,
        detail="Bạn đang tải dữ liệu quá nhanh. Vui lòng chậm lại.",
        headers={"Retry-After": str(READ_WINDOW)},
    )


Session = Annotated[AuthContext, Depends(require_session)]
Member = Annotated[AuthContext, Depends(require_member)]
Admin = Annotated[AuthContext, Depends(require_admin)]
