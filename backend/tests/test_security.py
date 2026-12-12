import pytest
from fastapi.routing import APIRoute
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.api.deps import require_admin, require_member, require_session
from app.core.security import password_problem
from app.core.text import normalize_name
from app.db.session import SessionLocal
from app.main import app
from app.services.audit import audit

# Endpoint không cần đăng nhập.
PUBLIC = {
    "/api/health",
    "/api/auth/register",
    "/api/auth/login",
    "/api/auth/login/mfa",
    "/api/auth/accept-invite",
    "/api/auth/verify-email",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    # Kho file local khi dev: quyền truy cập là chữ ký HMAC trên URL; production luôn 404.
    "/api/dev-media/{key:path}",
}
# Endpoint chỉ cần đăng nhập (dùng cho tài khoản chưa được duyệt).
SESSION_ONLY = {
    "/api/auth/me",
    "/api/auth/logout",
    "/api/auth/resend-verification",
    "/api/auth/claim",
    "/api/auth/change-password",
    "/api/auth/totp/setup",
    "/api/auth/totp/enable",
    "/api/auth/totp/disable",
    "/api/auth/totp/recovery-codes",
}


def _calls(dependant) -> set:  # type: ignore[no-untyped-def]
    found = {dependant.call}
    for sub in dependant.dependencies:
        found |= _calls(sub)
    return found


def effective_routes() -> list[tuple[str, set[str], object]]:
    """Mọi endpoint thật (FastAPI mới lồng router con trong _IncludedRouter)."""
    out = []
    for route in app.routes:
        if isinstance(route, APIRoute):
            out.append((route.path, route.methods, route.dependant))
        elif hasattr(route, "effective_route_contexts"):
            for ctx in route.effective_route_contexts():
                out.append((ctx.path, set(ctx.methods or ()), ctx.dependant))
    return out


def test_route_protection() -> None:
    """Mọi endpoint ngoài danh sách cho phép đều phải yêu cầu member (hoặc admin)."""
    routes = effective_routes()
    paths = {path for path, _, _ in routes}
    # Chống test "pass rỗng": phải thấy đủ các endpoint quan trọng.
    assert len(routes) >= 30, f"chỉ thấy {len(routes)} route"
    assert {"/api/clan", "/api/tree", "/api/admin/users", "/api/requests"} <= paths
    assert PUBLIC <= paths and SESSION_ONLY <= paths

    for path, _, dependant in routes:
        calls = _calls(dependant)
        if path in PUBLIC:
            continue
        if path in SESSION_ONLY:
            assert require_session in calls, path
            continue
        assert require_member in calls, f"{path} chưa được bảo vệ"
        if path.startswith("/api/admin"):
            assert require_admin in calls, f"{path} thiếu quyền admin"


async def test_unauthenticated_gets_401(client: AsyncClient) -> None:
    assert (await client.get("/api/clan")).status_code == 401


async def test_csrf_protection() -> None:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        body = {"email": "x@example.com", "password": "abc"}
        assert (await c.post("/api/auth/login", json=body)).status_code == 403
        evil = {"X-CSRF-Protection": "1", "Origin": "https://evil.example"}
        assert (await c.post("/api/auth/login", json=body, headers=evil)).status_code == 403
        cross = {"X-CSRF-Protection": "1", "Sec-Fetch-Site": "cross-site"}
        assert (await c.post("/api/auth/login", json=body, headers=cross)).status_code == 403


async def test_security_headers(client: AsyncClient) -> None:
    res = await client.get("/api/health")
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "DENY"
    assert res.headers["cache-control"] == "no-store"
    assert "noindex" in res.headers["x-robots-tag"]


async def test_body_size_limit(client: AsyncClient) -> None:
    res = await client.post(
        "/api/auth/login", content=b"x" * 1_000_001, headers={"content-type": "application/json"}
    )
    assert res.status_code == 413


async def test_audit_log_is_append_only() -> None:
    async with SessionLocal() as db:
        audit(db, action="test", entity="test")
        await db.commit()
        for stmt in ("UPDATE audit_log SET action = 'x'", "DELETE FROM audit_log"):
            with pytest.raises(DBAPIError, match="append-only"):
                await db.execute(text(stmt))
            await db.rollback()


def test_password_policy() -> None:
    assert password_problem("ngan") is not None
    assert password_problem("matkhau123") is not None
    assert password_problem("nguyenvanan-2024", full_name="Nguyễn Văn An") is not None
    assert password_problem("Nguyễn-Văn-An-2024", full_name="Nguyễn Văn An") is not None
    assert password_problem("cay-da-dau-lang-2025", full_name="Nguyễn Văn An") is None
    assert password_problem("nguyenan2024xx", full_name="nguyen an") is not None
    assert password_problem("abc-xyz-rất-dài-nhé") is None


def test_normalize_name() -> None:
    assert normalize_name("Nguyễn  Văn Đức") == "nguyen van duc"
    assert normalize_name("Trần Thị Bích", None, "Bé Ba") == "tran thi bich | be ba"


def test_prod_rejects_spoofable_ip_header() -> None:
    from pydantic import ValidationError

    from app.core.config import Settings

    common = {"env": "prod", "database_url": "postgresql+asyncpg://x/y", "secret_key": "k" * 40}
    with pytest.raises(ValidationError):
        Settings(**common, client_ip_header="x-forwarded-for")
    assert Settings(**common, client_ip_header="cf-connecting-ip").session_cookie_name == (
        "__Host-session"
    )


async def test_dev_media_off_in_prod(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import storage

    monkeypatch.setattr(storage, "use_local", lambda: False)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        assert (await c.get("/api/dev-media/q/x?op=get")).status_code == 404
