from email.message import EmailMessage
from email.utils import format_datetime, make_msgid, parseaddr
from pathlib import Path
from typing import Any

import aiosmtplib
from jinja2 import Environment, FileSystemLoader, StrictUndefined

from app.core.config import get_settings
from app.db.base import utcnow

_TEMPLATES = Path(__file__).resolve().parent.parent / "templates" / "email"
_env = Environment(
    loader=FileSystemLoader(_TEMPLATES),
    undefined=StrictUndefined,
    autoescape=False,  # noqa: S701 — chỉ gửi email text thuần, không render HTML
    keep_trailing_newline=True,
)

SUBJECTS = {
    "verify_email": "Xác thực email của bạn",
    "already_registered": "Có người vừa đăng ký bằng email của bạn",
    "reset_password": "Đặt lại mật khẩu",
    "password_changed": "Mật khẩu của bạn vừa được thay đổi",
    "account_locked": "Cảnh báo: tài khoản tạm khoá do đăng nhập sai nhiều lần",
    "account_approved": "Tài khoản của bạn đã được duyệt",
    "account_rejected": "Về tài khoản gia phả của bạn",
    "new_account_pending": "Có tài khoản mới chờ duyệt",
    "new_request": "Có đề xuất mới chờ duyệt",
    "request_reviewed": "Đề xuất của bạn đã được xem xét",
    "security_notice": "Thông báo bảo mật tài khoản",
    "invite": "Lời mời tham gia trang gia phả dòng họ",
    "security_alert": "Cảnh báo bảo mật: tài khoản bị tự động khoá",
}


def render(template: str, context: dict[str, Any]) -> tuple[str, str]:
    settings = get_settings()
    body = _env.get_template(f"{template}.txt").render(app_url=settings.app_url, **context)
    return SUBJECTS[template], body


async def send(to: str, template: str, context: dict[str, Any]) -> None:
    settings = get_settings()
    subject, body = render(template, context)
    msg = EmailMessage()
    msg["From"] = settings.email_from
    msg["To"] = to
    msg["Subject"] = subject
    # Thiếu Date / Message-ID là một dấu hiệu thư rác với nhiều bộ lọc.
    msg["Date"] = format_datetime(utcnow())
    msg["Message-ID"] = make_msgid(domain=parseaddr(settings.email_from)[1].rpartition("@")[2])
    msg["Auto-Submitted"] = "auto-generated"  # để hộp thư của người nhận không tự trả lời
    msg.set_content(body)
    await aiosmtplib.send(
        msg,
        hostname=settings.smtp_host,
        port=settings.smtp_port,
        username=settings.smtp_user or None,
        password=settings.smtp_password or None,
        start_tls=settings.smtp_starttls,
    )
