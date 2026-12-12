"""Cloudflare Turnstile: chống bot ở đăng ký / đăng nhập / quên mật khẩu.

Chỉ bật khi đặt TURNSTILE_SECRET_KEY. Trình duyệt gửi token qua header X-Turnstile-Token.
"""

import asyncio
import json
import logging
import urllib.parse
import urllib.request

from fastapi import HTTPException, Request, status

from app.core.config import get_settings

VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
HEADER = "x-turnstile-token"
log = logging.getLogger(__name__)


def _siteverify(secret: str, token: str, ip: str | None) -> dict:
    data = {"secret": secret, "response": token}
    if ip:
        data["remoteip"] = ip
    req = urllib.request.Request(  # noqa: S310 — URL cố định https
        VERIFY_URL, data=urllib.parse.urlencode(data).encode(), method="POST"
    )
    with urllib.request.urlopen(req, timeout=8) as res:  # noqa: S310
        return json.loads(res.read())


async def check(request: Request, ip: str | None) -> None:
    secret = get_settings().turnstile_secret_key
    if not secret:
        return
    token = request.headers.get(HEADER, "")
    ok = False
    if 0 < len(token) <= 4096:
        try:
            result = await asyncio.to_thread(_siteverify, secret, token, ip)
            ok = bool(result.get("success"))
        except Exception:
            # Cloudflare không trả lời: chặn (an toàn hơn cho phép), ghi log để admin biết.
            log.exception("Turnstile siteverify lỗi")
    if not ok:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Chưa xác minh được bạn không phải máy. Tải lại trang rồi thử lại.",
        )
