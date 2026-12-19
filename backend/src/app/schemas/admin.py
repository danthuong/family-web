import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, EmailStr, Field

from app.core.normalize import PersonName
from app.models.enums import UserRole, UserStatus
from app.schemas.auth import StrictModel


class UserFilter(StrEnum):
    PENDING = "pending"  # đã xác thực email, chờ duyệt
    UNVERIFIED = "unverified"  # chưa xác thực email
    ACTIVE = "active"
    INVITED = "invited"  # admin đã mời, chưa nhận lời mời
    SUSPENDED = "suspended"
    REJECTED = "rejected"


class AdminUserOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: UserRole
    status: UserStatus
    email_verified: bool
    claim_note: str | None
    created_at: datetime
    approved_at: datetime | None
    approved_by_name: str | None
    last_login_at: datetime | None
    person_id: uuid.UUID | None = None
    person_name: str | None = None
    totp_enabled: bool = False
    invited: bool = False


class AdminUserPage(BaseModel):
    items: list[AdminUserOut]
    total: int


class UserCounts(BaseModel):
    pending: int
    unverified: int
    active: int
    invited: int
    suspended: int
    rejected: int


class UserActionIn(StrictModel):
    note: str | None = Field(default=None, max_length=500)


class ActivityOut(BaseModel):
    id: int
    action: str
    actor_name: str | None
    target_name: str | None
    target_email: str | None
    note: str | None
    at: datetime


class LinkPersonIn(StrictModel):
    person_id: uuid.UUID | None  # None = gỡ liên kết


class RoleIn(StrictModel):
    role: UserRole
    password: str = Field(min_length=1, max_length=128)  # mật khẩu của admin đang thao tác


class ReauthIn(StrictModel):
    password: str = Field(min_length=1, max_length=128)


class InviteIn(StrictModel):
    email: EmailStr = Field(max_length=254)
    full_name: PersonName
    person_id: uuid.UUID | None = None
