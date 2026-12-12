import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, User
from app.models.enums import UserRole, UserStatus
from app.services.jobs import enqueue_email


async def active_admins(db: AsyncSession) -> list[User]:
    stmt = select(User).where(User.role == UserRole.ADMIN, User.status == UserStatus.ACTIVE)
    return list((await db.execute(stmt)).scalars())


async def notify_admins(
    db: AsyncSession,
    *,
    type: str,
    ref_type: str,
    ref_id: uuid.UUID,
    data: dict[str, Any],
    exclude_user_id: uuid.UUID | None = None,
    email_template: str | None = None,
) -> None:
    """Tạo thông báo trong app (và tuỳ chọn email) cho mọi admin, trừ người thực hiện."""
    for admin in await active_admins(db):
        if admin.id == exclude_user_id:
            continue
        db.add(
            Notification(user_id=admin.id, type=type, ref_type=ref_type, ref_id=ref_id, data=data)
        )
        if email_template:
            enqueue_email(db, admin.email, email_template, admin_name=admin.full_name, **data)


async def on_email_verified(db: AsyncSession, user: User) -> None:
    """Tài khoản vừa xác thực email và đang chờ → báo admin có người cần duyệt."""
    if user.status != UserStatus.PENDING:
        return
    await notify_admins(
        db,
        type="user.pending",
        ref_type="user",
        ref_id=user.id,
        data={"target_name": user.full_name, "target_email": user.email},
        email_template="new_account_pending",
    )
