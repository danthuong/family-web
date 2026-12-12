from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.cli import create_admin
from app.db.session import SessionLocal
from app.main import app
from app.models import AuditLog, Notification, User
from app.models.enums import UserStatus
from tests.conftest import STRONG_PASSWORD, enable_test_totp, last_email, login, make_user, register

ClientFactory = Callable[[], AsyncIterator[AsyncClient]]


@asynccontextmanager
async def new_client() -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        headers={"X-CSRF-Protection": "1"},
    ) as c:
        yield c


async def user_id(email: str) -> str:
    async with SessionLocal() as db:
        return str((await db.execute(select(User.id).where(User.email == email))).scalar_one())


@pytest.fixture
async def admin() -> AsyncIterator[AsyncClient]:
    await create_admin("admin1@example.com", "Trưởng Họ Một", STRONG_PASSWORD)
    await create_admin("admin2@example.com", "Trưởng Họ Hai", STRONG_PASSWORD)
    await enable_test_totp("admin1@example.com", "admin2@example.com")
    async with new_client() as c:
        assert await login(c, "admin1@example.com") == 200
        yield c


async def test_member_cannot_use_admin_api(client: AsyncClient) -> None:
    await make_user(client, "thuong@example.com")
    assert await login(client, "thuong@example.com") == 200
    assert (await client.get("/api/admin/users")).status_code == 403


async def test_verified_signup_notifies_admins(admin: AsyncClient, client: AsyncClient) -> None:
    await register(client, "moi@example.com", "Người Mới")
    token = (await last_email("moi@example.com", "verify_email"))["context"]["token"]
    assert (await client.post("/api/auth/verify-email", json={"token": token})).status_code == 200

    assert await last_email("admin1@example.com", "new_account_pending")
    assert await last_email("admin2@example.com", "new_account_pending")
    counts = (await admin.get("/api/admin/users/counts")).json()
    assert counts["pending"] == 1 and counts["unverified"] == 0

    page = (await admin.get("/api/admin/users", params={"filter": "pending"})).json()
    assert page["total"] == 1 and page["items"][0]["email"] == "moi@example.com"


async def test_approve_flow_logs_and_notifies_other_admins(
    admin: AsyncClient, client: AsyncClient
) -> None:
    await make_user(client, "cho@example.com", status=UserStatus.PENDING)
    uid = await user_id("cho@example.com")

    res = await admin.post(f"/api/admin/users/{uid}/approve", json={"note": "Con bác Hai"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "active" and body["approved_by_name"] == "Trưởng Họ Một"
    assert await last_email("cho@example.com", "account_approved")

    # Người được duyệt vào xem được dữ liệu.
    assert await login(client, "cho@example.com") == 200
    assert (await client.get("/api/clan")).status_code == 200

    async with SessionLocal() as db:
        log = (
            await db.execute(select(AuditLog).where(AuditLog.action == "user.approved"))
        ).scalar_one()
        notes = (await db.execute(select(Notification))).scalars().all()
    assert log.after == {"status": "active", "note": "Con bác Hai"}
    admin2 = await user_id("admin2@example.com")
    # Chỉ admin còn lại được báo, người duyệt thì không.
    assert [str(n.user_id) for n in notes if n.type == "user.approved"] == [admin2]

    activity = (await admin.get("/api/admin/users/activity")).json()
    assert activity[0]["action"] == "user.approved"
    assert activity[0]["actor_name"] == "Trưởng Họ Một"
    assert activity[0]["target_email"] == "cho@example.com"

    # Admin 2 thấy thông báo.
    async with new_client() as c2:
        assert await login(c2, "admin2@example.com") == 200
        notifs = (await c2.get("/api/notifications")).json()
        assert notifs["unread"] == 1
        assert notifs["items"][0]["data"]["actor_name"] == "Trưởng Họ Một"
        await c2.post("/api/notifications/read-all")
        assert (await c2.get("/api/notifications")).json()["unread"] == 0


async def test_cannot_approve_unverified(admin: AsyncClient, client: AsyncClient) -> None:
    await make_user(client, "chua@example.com", verified=False, status=UserStatus.PENDING)
    res = await admin.post(f"/api/admin/users/{await user_id('chua@example.com')}/approve", json={})
    assert res.status_code == 409


async def test_reject_revokes_sessions(admin: AsyncClient, client: AsyncClient) -> None:
    await make_user(client, "la@example.com", status=UserStatus.PENDING)
    assert await login(client, "la@example.com") == 200
    uid = await user_id("la@example.com")
    res = await admin.post(f"/api/admin/users/{uid}/reject", json={"note": "Không rõ là ai"})
    assert res.json()["status"] == "rejected"
    assert (await client.get("/api/auth/me")).status_code == 401
    email = await last_email("la@example.com", "account_rejected")
    assert email["context"]["note"] == "Không rõ là ai"
    assert await login(client, "la@example.com") == 403


async def test_suspend_and_reactivate(admin: AsyncClient, client: AsyncClient) -> None:
    await make_user(client, "khoa@example.com")
    assert await login(client, "khoa@example.com") == 200
    uid = await user_id("khoa@example.com")

    assert (await admin.post(f"/api/admin/users/{uid}/suspend", json={})).status_code == 200
    assert (await client.get("/api/auth/me")).status_code == 401

    res = await admin.post(f"/api/admin/users/{uid}/approve", json={})
    assert res.json()["status"] == "active"
    actions = [a["action"] for a in (await admin.get("/api/admin/users/activity")).json()]
    assert actions[:2] == ["user.reactivated", "user.suspended"]


async def test_admin_guards(admin: AsyncClient) -> None:
    me = await user_id("admin1@example.com")
    other = await user_id("admin2@example.com")
    assert (await admin.post(f"/api/admin/users/{me}/suspend", json={})).status_code == 400
    assert (await admin.post(f"/api/admin/users/{other}/suspend", json={})).status_code == 409
