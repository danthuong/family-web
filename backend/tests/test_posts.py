"""Bản tin: admin đăng trực tiếp, member đề xuất qua luồng duyệt."""

from collections.abc import AsyncIterator

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.cli import create_admin
from app.db.session import SessionLocal
from app.models import AuditLog, Notification
from tests.conftest import STRONG_PASSWORD, enable_test_totp, login, make_user
from tests.test_admin_users import new_client

POST = {
    "title": "Họp họ cuối năm",
    "category": "event",
    "excerpt": "Mời bà con về nhà thờ họ.",
    "body_md": "Chi tiết **họp họ** <script>alert(1)</script>",
    "event_date": "2099-01-20",
    "event_place": "Nhà thờ họ",
}


@pytest.fixture
async def admin() -> AsyncIterator[AsyncClient]:
    await create_admin("admin1@example.com", "Trưởng Họ Một", STRONG_PASSWORD)
    await create_admin("admin2@example.com", "Trưởng Họ Hai", STRONG_PASSWORD)
    await enable_test_totp("admin1@example.com", "admin2@example.com")
    async with new_client() as c:
        assert await login(c, "admin1@example.com") == 200
        yield c


@pytest.fixture
async def member() -> AsyncIterator[AsyncClient]:
    async with new_client() as c:
        await make_user(c, "chau@example.com")
        assert await login(c, "chau@example.com") == 200
        yield c


async def _notes(type_: str) -> list[Notification]:
    async with SessionLocal() as db:
        return list(
            (await db.execute(select(Notification).where(Notification.type == type_))).scalars()
        )


async def test_admin_draft_then_publish(admin: AsyncClient, member: AsyncClient) -> None:
    res = await admin.post("/api/admin/posts", json={**POST, "publish": False})
    assert res.status_code == 201, res.text
    post = res.json()
    assert post["published_at"] is None
    # Nháp: member không thấy.
    assert (await member.get("/api/posts")).json()["total"] == 0
    assert (await member.get(f"/api/posts/{post['id']}")).status_code == 404

    res = await admin.put(f"/api/admin/posts/{post['id']}", json={**POST, "pinned": True})
    assert res.status_code == 200, res.text
    assert res.json()["published_at"] is not None

    page = (await member.get("/api/posts")).json()
    assert page["total"] == 1 and page["items"][0]["pinned"] is True
    upcoming = (await member.get("/api/posts", params={"upcoming": "true"})).json()
    assert upcoming["total"] == 1  # event_date 2099 còn ở phía trước
    detail = (await member.get(f"/api/posts/{post['id']}")).json()
    assert detail["body_md"] == POST["body_md"]  # lưu nguyên văn; giao diện không render HTML
    assert detail["author_name"] == "Trưởng Họ Một"
    # Thành viên và admin khác được báo; người đăng thì không.
    notes = await _notes("post.published")
    assert len(notes) == 2

    # Sửa tiếp không báo lại.
    await admin.put(f"/api/admin/posts/{post['id']}", json={**POST, "title": "Họp họ 2027"})
    assert len(await _notes("post.published")) == 2

    assert (await admin.delete(f"/api/admin/posts/{post['id']}")).status_code == 204
    assert (await member.get("/api/posts")).json()["total"] == 0
    async with SessionLocal() as db:
        actions = list(
            (await db.execute(select(AuditLog.action).where(AuditLog.entity == "post"))).scalars()
        )
    assert actions == ["post.created", "post.published", "post.updated", "post.deleted"]


async def test_member_proposes_post(admin: AsyncClient, member: AsyncClient) -> None:
    # Member không đăng trực tiếp được.
    assert (await member.post("/api/admin/posts", json=POST)).status_code in (403, 404)

    res = await member.post("/api/requests", json={"kind": "post_create", "payload": POST})
    assert res.status_code == 201, res.text
    req = res.json()
    assert req["target_name"] == POST["title"]
    assert req["status"] == "pending"
    assert (await member.get("/api/posts")).json()["total"] == 0

    res = await admin.post(
        f"/api/admin/requests/{req['id']}/approve",
        json={"note": "Đăng", "payload": {**POST, "title": "Họp họ cuối năm 2026"}},
    )
    assert res.status_code == 200, res.text
    items = (await member.get("/api/posts")).json()["items"]
    assert items[0]["title"] == "Họp họ cuối năm 2026"
    assert items[0]["author_name"] == "Nguyễn Văn Thử"  # người đề xuất là tác giả
    detail = (await member.get(f"/api/posts/{items[0]['id']}")).json()
    assert detail["approved_by_name"] == "Trưởng Họ Một"


async def test_admin_post_via_request_is_published(admin: AsyncClient) -> None:
    res = await admin.post("/api/requests", json={"kind": "post_create", "payload": POST})
    assert res.status_code == 201, res.text
    assert res.json()["status"] == "approved"
    assert (await admin.get("/api/posts")).json()["total"] == 1


async def test_post_validation(admin: AsyncClient) -> None:
    res = await admin.post("/api/admin/posts", json={**POST, "title": "x"})
    assert res.status_code == 422
    res = await admin.post("/api/admin/posts", json={**POST, "category": "spam"})
    assert res.status_code == 422
    res = await admin.post("/api/admin/posts", json={**POST, "extra": 1})
    assert res.status_code == 422


async def test_clan_details(admin: AsyncClient) -> None:
    body = {
        "name": "Họ Nguyễn",
        "tagline": "Uống nước nhớ nguồn",
        "ancestor_memorial": "Mùng 10 tháng 3 âm lịch",
        "contact_name": "Ông Nguyễn Văn Trưởng",
        "contact_phone": "0900000000",
    }
    res = await admin.put("/api/admin/clan", json=body)
    assert res.status_code == 200, res.text
    clan = (await admin.get("/api/clan")).json()
    assert clan["tagline"] == "Uống nước nhớ nguồn"
    assert clan["ancestor_memorial"] == "Mùng 10 tháng 3 âm lịch"
    assert clan["member_count"] == 2
