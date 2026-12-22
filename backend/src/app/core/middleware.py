"""Middleware ASGI thuần: header bảo mật, chống CSRF, giới hạn body, chặn NUL trên URL."""

import json
from urllib.parse import urlsplit

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import Settings

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
CSRF_HEADER = b"x-csrf-protection"


async def _reject(send: Send, status: int, detail: str) -> None:
    body = json.dumps({"detail": detail}, ensure_ascii=False).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json; charset=utf-8"),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self.app = app
        self.headers = [
            (b"x-content-type-options", b"nosniff"),
            (b"x-frame-options", b"DENY"),
            (b"referrer-policy", b"no-referrer"),
            (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'"),
            (b"cross-origin-resource-policy", b"same-origin"),
            (b"cache-control", b"no-store"),
            (b"x-robots-tag", b"noindex, nofollow"),
        ]
        if settings.is_prod:
            self.headers.append(
                (b"strict-transport-security", b"max-age=63072000; includeSubDomains; preload")
            )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                existing = {k.lower() for k, _ in message.get("headers", [])}
                extra = [(k, v) for k, v in self.headers if k not in existing]
                message["headers"] = [*message.get("headers", []), *extra]
            await send(message)

        await self.app(scope, receive, send_with_headers)


class CSRFMiddleware:
    """Với request thay đổi dữ liệu:
    - bắt buộc header tuỳ chỉnh `X-CSRF-Protection` (trang web khác không gửi được
      nếu không qua CORS, mà backend không bật CORS);
    - nếu trình duyệt gửi `Origin` / `Sec-Fetch-Site` thì phải là cùng nguồn.
    """

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self.app = app
        parts = urlsplit(settings.app_url)
        self.allowed_origin = f"{parts.scheme}://{parts.netloc}".encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in UNSAFE_METHODS:
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        origin = headers.get(b"origin")
        fetch_site = headers.get(b"sec-fetch-site")
        if (
            CSRF_HEADER not in headers
            or (origin is not None and origin != self.allowed_origin)
            or (fetch_site is not None and fetch_site not in (b"same-origin", b"none"))
        ):
            await _reject(send, 403, "Yêu cầu không hợp lệ.")
            return
        await self.app(scope, receive, send)


class NulByteMiddleware:
    """Chặn ký tự NUL trên URL (đường dẫn và mọi tham số): Postgres không nhận, chỉ gây lỗi 500.
    Body JSON thì StrictModel lo."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and (
            b"%00" in scope.get("query_string", b"")
            or b"\x00" in scope.get("query_string", b"")
            or "\x00" in scope["path"]
        ):
            await _reject(send, 400, "Yêu cầu không hợp lệ.")
            return
        await self.app(scope, receive, send)


class BodySizeLimitMiddleware:
    def __init__(
        self, app: ASGIApp, max_bytes: int, overrides: dict[str, int] | None = None
    ) -> None:
        self.app = app
        self.max_bytes = max_bytes
        # Tiền tố đường dẫn → giới hạn riêng (vd. upload file ở kho local khi dev).
        self.overrides = overrides or {}

    def _limit(self, path: str) -> int:
        for prefix, limit in self.overrides.items():
            if path.startswith(prefix):
                return limit
        return self.max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        max_bytes = self._limit(scope["path"])
        declared = dict(scope["headers"]).get(b"content-length")
        if declared is not None and (not declared.isdigit() or int(declared) > max_bytes):
            await _reject(send, 413, "Dữ liệu gửi lên quá lớn.")
            return

        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > max_bytes:
                    raise ValueError("request body too large")
            return message

        await self.app(scope, limited_receive, send)
