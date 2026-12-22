import uuid
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.core.normalize import PersonName
from app.core.security import PASSWORD_MAX
from app.core.text import has_unstorable_text
from app.models.enums import UserRole, UserStatus


class StrictModel(BaseModel):
    """Gốc của mọi body gửi lên: không nhận trường lạ, tự cắt khoảng trắng đầu/cuối chuỗi,
    từ chối ký tự không lưu được (NUL, surrogate lẻ) ở bất kỳ ô nào."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @model_validator(mode="before")
    @classmethod
    def _storable_text(cls, data: Any) -> Any:
        if has_unstorable_text(data):
            raise ValueError("Nội dung có ký tự không hợp lệ. Hãy xoá phần vừa dán rồi gõ lại.")
        return data


class RegisterIn(StrictModel):
    email: EmailStr = Field(max_length=254)
    # Không strip mật khẩu: độ dài được kiểm tra lại trong password_problem().
    password: str = Field(max_length=PASSWORD_MAX)
    full_name: PersonName

    @field_validator("email")
    @classmethod
    def lower_email(cls, v: str) -> str:
        return v.lower()


class LoginIn(StrictModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class TokenIn(StrictModel):
    token: str = Field(min_length=10, max_length=100)


class EmailIn(StrictModel):
    email: EmailStr = Field(max_length=254)


class ResetPasswordIn(StrictModel):
    token: str = Field(min_length=10, max_length=100)
    password: str = Field(max_length=PASSWORD_MAX)


class ChangePasswordIn(StrictModel):
    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX)
    new_password: str = Field(max_length=PASSWORD_MAX)


class ClaimIn(StrictModel):
    claim_note: str = Field(min_length=3, max_length=1000)


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: UserRole
    status: UserStatus
    email_verified: bool
    is_member: bool
    person_id: uuid.UUID | None
    claim_note: str | None
    totp_enabled: bool


class MessageOut(BaseModel):
    message: str


# ---------- 2FA ----------


class MfaRequiredOut(BaseModel):
    """Mật khẩu đúng nhưng cần thêm mã 2FA. Chưa có phiên đăng nhập."""

    mfa_required: bool = True
    mfa_token: str


class LoginMfaIn(StrictModel):
    mfa_token: str = Field(min_length=10, max_length=100)
    code: str = Field(min_length=6, max_length=20)  # mã 6 số hoặc mã khôi phục xxxxx-xxxxx


class PasswordIn(StrictModel):
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class PasswordCodeIn(StrictModel):
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)
    code: str = Field(min_length=6, max_length=20)


class CodeIn(StrictModel):
    code: str = Field(min_length=6, max_length=20)


class TotpSetupOut(BaseModel):
    secret: str
    otpauth_uri: str


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]


class AcceptInviteIn(StrictModel):
    token: str = Field(min_length=10, max_length=100)
    password: str = Field(max_length=PASSWORD_MAX)
