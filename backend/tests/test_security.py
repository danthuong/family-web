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
    "/api/auth/verify-email",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
}
# Endpoint chỉ cần đăng nhập (dùng cho tài khoản chưa được duyệt).
SESSION_ONLY = {
    "/api/auth/me",
    "/api/auth/logout",
    "/api/auth/resend-verification",
    "/api/auth/claim",
    "/api/auth/change-password",
}


def _calls(dependant) -> set:  # type: ignore[no-untyped-def]
    found = {dependant.call}
    for sub in dependant.dependencies:
        found |= _calls(sub)
    return found


def test_route_protection() -> None:
    """Mọi endpoint ngoài danh sách cho phép đều phải yêu cầu member (hoặc admin)."""
    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        calls = _calls(route.dependant)
        if route.path in PUBLIC:
            continue
        if route.path in SESSION_ONLY:
            assert require_session in calls, route.path
            continue
        assert require_member in calls, f"{route.path} chưa được bảo vệ"
        if route.path.startswith("/api/admin"):
            assert require_admin in calls, route.path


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
