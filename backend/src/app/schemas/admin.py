import uuid
from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field

from app.models.enums import UserRole, UserStatus
from app.schemas.auth import StrictModel


class UserFilter(StrEnum):
    PENDING = "pending"  # đã xác thực email, chờ duyệt
    UNVERIFIED = "unverified"  # chưa xác thực email
    ACTIVE = "active"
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


class AdminUserPage(BaseModel):
    items: list[AdminUserOut]
    total: int


class UserCounts(BaseModel):
    pending: int
    unverified: int
    active: int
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
