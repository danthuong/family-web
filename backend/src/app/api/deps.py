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
from app.models.enums import UserRole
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


async def require_admin(auth: Annotated[AuthContext, Depends(require_member)]) -> AuthContext:
    # Giai đoạn 3: bắt buộc admin đã bật 2FA (totp_enabled_at) và phiên đã qua bước 2FA.
    if auth.user.role != UserRole.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Chỉ dành cho quản trị viên.")
    return auth


Session = Annotated[AuthContext, Depends(require_session)]
Member = Annotated[AuthContext, Depends(require_member)]
Admin = Annotated[AuthContext, Depends(require_admin)]
