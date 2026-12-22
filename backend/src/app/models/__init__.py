"""Import mọi model để chúng được đăng ký vào Base.metadata (Alembic autogenerate cần)."""

from app.models.content import (
    AuditLog,
    ChangeRequest,
    IdempotencyKey,
    Job,
    Media,
    MediaPerson,
    Notification,
    Post,
    PostComment,
    PostMedia,
    PostReaction,
    PushSubscription,
)
from app.models.person import (
    Branch,
    ClanSettings,
    ParentChild,
    Person,
    PersonDescription,
    PersonEducation,
    Union,
)
from app.models.user import AuthToken, RateLimitBucket, User, UserSession

__all__ = [
    "AuditLog",
    "AuthToken",
    "Branch",
    "ChangeRequest",
    "ClanSettings",
    "IdempotencyKey",
    "Job",
    "Media",
    "MediaPerson",
    "Notification",
    "ParentChild",
    "Person",
    "PersonDescription",
    "PersonEducation",
    "Post",
    "PostComment",
    "PostMedia",
    "PostReaction",
    "PushSubscription",
    "RateLimitBucket",
    "Union",
    "User",
    "UserSession",
]
