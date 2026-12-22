from enum import StrEnum

from sqlalchemy import Enum


def pg_enum(enum_cls: type[StrEnum], name: str) -> Enum:
    """Enum Postgres lưu theo value (chữ thường), không theo tên member."""
    return Enum(enum_cls, name=name, values_callable=lambda e: [m.value for m in e])


class UserRole(StrEnum):
    MEMBER = "member"
    ADMIN = "admin"


class UserStatus(StrEnum):
    PENDING = "pending"
    ACTIVE = "active"
    SUSPENDED = "suspended"
    REJECTED = "rejected"


class TokenPurpose(StrEnum):
    VERIFY_EMAIL = "verify_email"
    RESET_PASSWORD = "reset_password"  # noqa: S105 — tên mục đích token, không phải mật khẩu
    INVITE = "invite"
    MFA_LOGIN = "mfa_login"  # bước 2 khi đăng nhập (sống 5 phút)


class Gender(StrEnum):
    MALE = "male"
    FEMALE = "female"
    UNKNOWN = "unknown"


class ParentKind(StrEnum):
    BIOLOGICAL = "biological"
    ADOPTED = "adopted"
    STEP = "step"


class UnionStatus(StrEnum):
    MARRIED = "married"
    DIVORCED = "divorced"
    WIDOWED = "widowed"


class EducationLevel(StrEnum):
    PRIMARY = "primary"  # Tiểu học
    LOWER_SECONDARY = "lower_secondary"  # THCS
    UPPER_SECONDARY = "upper_secondary"  # THPT
    VOCATIONAL = "vocational"  # Trung cấp
    COLLEGE = "college"  # Cao đẳng
    BACHELOR = "bachelor"  # Đại học
    MASTER = "master"  # Thạc sĩ
    DOCTORATE = "doctorate"  # Tiến sĩ
    OTHER = "other"


class MediaStatus(StrEnum):
    QUARANTINE = "quarantine"  # đã xin URL, chưa báo tải xong
    PROCESSING = "processing"  # worker đang kiểm tra / mã hoá lại
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class RequestKind(StrEnum):
    PERSON_CREATE = "person_create"
    PERSON_UPDATE = "person_update"
    PERSON_DELETE = "person_delete"
    RELATION_CREATE = "relation_create"
    RELATION_DELETE = "relation_delete"
    MEDIA_UPLOAD = "media_upload"
    PERSON_MERGE = "person_merge"
    POST_CREATE = "post_create"
    ACCOUNT_LINK = "account_link"  # "tôi là người này trong cây"


class RequestStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"
    SUPERSEDED = "superseded"


class ReactionKind(StrEnum):
    LIKE = "like"
    LOVE = "love"
    RESPECT = "respect"
    CONGRATS = "congrats"
    SAD = "sad"


class PostCategory(StrEnum):
    ANNOUNCEMENT = "announcement"  # Thông báo
    EVENT = "event"  # Sự kiện, giỗ chạp, họp họ
    NEWS = "news"  # Tin tức
    CELEBRATION = "celebration"  # Tin vui: cưới hỏi, sinh con, thành đạt
    OBITUARY = "obituary"  # Tin buồn
    DONATION = "donation"  # Công đức, quỹ họ
    EDUCATION = "education"  # Khuyến học
