from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    env: Literal["dev", "test", "prod"] = "dev"
    database_url: str
    app_url: str = "http://localhost:3000"
    secret_key: str = Field(min_length=32)

    # Header chứa IP thật của người dùng (dùng cho rate limit). Chỉ tin header mà proxy phía trước
    # GHI ĐÈ được, nếu không người dùng tự gửi header giả để né giới hạn.
    # - prod sau Cloudflare: "cf-connecting-ip" (Cloudflare luôn ghi đè).
    # - dev: "x-forwarded-for" (Next.js chỉ điền khi chưa có → giả được, chấp nhận khi dev).
    # - để trống: dùng IP kết nối trực tiếp.
    client_ip_header: str = "x-forwarded-for"

    # Số kết nối database của MỖI tiến trình. Tổng của mọi tiến trình phải nhỏ hơn
    # max_connections của Postgres (xem docs/DEPLOY.md mục 7).
    db_pool_size: int = Field(default=10, ge=1, le=100)
    # Worker: số ảnh xử lý cùng lúc. Mỗi ảnh lớn tốn tới vài trăm MB RAM.
    media_concurrency: int = Field(default=2, ge=1, le=16)

    # Phiên đăng nhập
    # Giữ đăng nhập trên thiết bị: 1 tháng không vào web mới phải đăng nhập lại.
    session_idle_days: int = 30
    # Hạn tối đa dù vào đều; admin có quyền lớn hơn nên ngắn hơn.
    session_absolute_days: int = 365
    admin_session_absolute_days: int = 90

    # Token qua email
    verify_email_ttl_hours: int = 24
    reset_password_ttl_minutes: int = 30

    # Khoá tài khoản khi đăng nhập sai
    login_max_failures: int = 5
    login_lock_base_minutes: int = 5
    login_lock_max_hours: int = 24

    max_body_bytes: int = 1_000_000

    r2_account_id: str = ""
    r2_access_key_id: str = ""
    r2_secret_access_key: str = ""
    r2_bucket: str = "giapha-media"
    # Khi chưa cấu hình R2 (chỉ dev/test): lưu file vào thư mục này, URL ký bằng SECRET_KEY.
    local_media_dir: str = ".media-dev"
    media_max_upload_bytes: int = 15 * 1024 * 1024

    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_starttls: bool = False
    email_from: str = "Gia phả <noreply@example.com>"

    # Thông báo đẩy (để trống = tắt). Tạo bằng: python -m app.cli new-push-key
    # Đổi khoá này thì mọi thiết bị phải bật lại thông báo.
    vapid_private_key: str = ""

    # Cloudflare Turnstile (để trống = tắt)
    turnstile_secret_key: str = ""

    @model_validator(mode="after")
    def _prod_safety(self) -> "Settings":
        if self.env == "prod" and self.client_ip_header.lower() == "x-forwarded-for":
            raise ValueError(
                "Ở production, CLIENT_IP_HEADER phải là cf-connecting-ip hoặc để trống."
            )
        return self

    @property
    def is_prod(self) -> bool:
        return self.env == "prod"

    @property
    def session_cookie_name(self) -> str:
        # __Host- bắt buộc Secure + Path=/ + không Domain → chống cookie bị ghi đè từ subdomain.
        return "__Host-session" if self.is_prod else "session"


@lru_cache
def get_settings() -> Settings:
    return Settings()
