"""Cảm xúc, bình luận dưới bản tin và thời hạn phiên đăng nhập."""

from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.cli import create_admin
from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import AuditLog, Notification, UserSession
from tests.conftest import STRONG_PASSWORD, enable_test_totp, login, make_user
from tests.test_admin_users import new_client
from tests.test_posts import POST


@pytest.fixture
async def admin() -> AsyncIterator[AsyncClient]:
    await create_admin("admin1@example.com", "Trưởng Họ Một", STRONG_PASSWORD)
    await enable_test_totp("admin1@example.com")
    async with new_client() as c:
        assert await login(c, "admin1@example.com") == 200
        yield c


async def _member(email: str) -> AsyncIterator[AsyncClient]:
    async with new_client() as c:
        await make_user(c, email)
        assert await login(c, email) == 200
        yield c


@pytest.fixture
async def member() -> AsyncIterator[AsyncClient]:
    async for c in _member("chau@example.com"):
        yield c


@pytest.fixture
async def other() -> AsyncIterator[AsyncClient]:
    async for c in _member("em@example.com"):
        yield c


async def new_post(admin: AsyncClient, **extra: Any) -> str:
    res = await admin.post("/api/admin/posts", json={**POST, "notify": False, **extra})
    assert res.status_code == 201, res.text
    return res.json()["id"]


async def say(c: AsyncClient, post: str, body: str) -> dict[str, Any]:
    res = await c.post(f"/api/posts/{post}/comments", json={"body": body})
    assert res.status_code == 201, res.text
    return res.json()


async def notes() -> list[Notification]:
    async with SessionLocal() as db:
        stmt = select(Notification).where(Notification.type == "post.commented")
        return list((await db.execute(stmt)).scalars())


async def test_one_reaction_each(
    admin: AsyncClient, member: AsyncClient, other: AsyncClient
) -> None:
    post = await new_post(admin)
    url = f"/api/posts/{post}/reaction"
    assert (await member.put(url, json={"kind": "like"})).json()["counts"] == {"like": 1}
    res = (await member.put(url, json={"kind": "love"})).json()  # đổi ý, không cộng dồn
    assert res["counts"] == {"love": 1} and res["mine"] == "love"
    res = (await other.put(url, json={"kind": "love"})).json()
    assert res["counts"] == {"love": 2}

    detail = (await admin.get(f"/api/posts/{post}")).json()
    assert detail["reactions"]["counts"] == {"love": 2} and detail["reactions"]["mine"] is None
    listed = (await member.get("/api/posts")).json()["items"][0]
    assert listed["reaction_count"] == 2 and listed["comment_count"] == 0
    who = (await member.get(f"/api/posts/{post}/reactions")).json()
    assert len(who) == 2 and set(who[0]) == {"name", "kind"}  # không lộ email

    res = (await member.delete(url)).json()
    assert res["counts"] == {"love": 1} and res["mine"] is None
    assert (await member.put(url, json={"kind": "angry"})).status_code == 422


async def test_obituary_has_no_congrats(admin: AsyncClient, member: AsyncClient) -> None:
    post = await new_post(admin, category="news")
    await member.put(f"/api/posts/{post}/reaction", json={"kind": "congrats"})
    await admin.put(f"/api/admin/posts/{post}", json={**POST, "category": "obituary"})
    reactions = (await member.get(f"/api/posts/{post}")).json()["reactions"]
    assert reactions == {"counts": {}, "mine": None, "allowed": ["respect", "sad"]}
    res = await member.put(f"/api/posts/{post}/reaction", json={"kind": "congrats"})
    assert res.status_code == 422
    res = await member.put(f"/api/posts/{post}/reaction", json={"kind": "respect"})
    assert res.status_code == 200


async def test_hidden_posts_have_no_interactions(admin: AsyncClient, member: AsyncClient) -> None:
    draft = await new_post(admin, publish=False)
    live = await new_post(admin)
    comment = await say(member, live, "Cháu sẽ về")
    await admin.delete(f"/api/admin/posts/{live}")
    for post in (draft, live):
        for method, path, body in (
            ("GET", "comments", None),
            ("POST", "comments", {"body": "x"}),
            ("PUT", "reaction", {"kind": "like"}),
            ("DELETE", "reaction", None),
            ("GET", "reactions", None),
        ):
            res = await member.request(method, f"/api/posts/{post}/{path}", json=body)
            assert res.status_code == 404, (method, path)
    url = f"/api/comments/{comment['id']}"
    assert (await member.put(url, json={"body": "sửa"})).status_code == 404


async def test_comment_pages(admin: AsyncClient, member: AsyncClient) -> None:
    post = await new_post(admin)
    for i in range(5):
        await say(member, post, f"Bình luận {i}")
    url = f"/api/posts/{post}/comments"
    page = (await member.get(url, params={"limit": 2})).json()
    assert [c["body"] for c in page["items"]] == ["Bình luận 3", "Bình luận 4"]
    assert page["has_older"] is True
    params = {"limit": 3, "before": page["items"][0]["id"]}
    # Mốc vừa bị xoá vẫn lấy tiếp được.
    await member.delete(f"/api/comments/{page['items'][0]['id']}")
    page = (await member.get(url, params=params)).json()
    assert [c["body"] for c in page["items"]] == ["Bình luận 0", "Bình luận 1", "Bình luận 2"]
    assert page["has_older"] is False
    assert (await member.get("/api/posts")).json()["items"][0]["comment_count"] == 4


async def test_comment_permissions(
    admin: AsyncClient, member: AsyncClient, other: AsyncClient
) -> None:
    post = await new_post(admin)
    mine = await say(member, post, "Cháu xin góp 500k")
    assert mine["mine"] and mine["can_delete"]
    url = f"/api/comments/{mine['id']}"
    seen = (await other.get(f"/api/posts/{post}/comments")).json()["items"][0]
    assert not seen["mine"] and not seen["can_delete"]
    assert (await other.put(url, json={"body": "đổi lời"})).status_code == 403
    assert (await other.delete(url)).status_code == 403
    assert (await admin.put(url, json={"body": "đổi lời"})).status_code == 403

    res = (await member.put(url, json={"body": "Cháu xin góp 1 triệu"})).json()
    assert res["edited"] and res["body"] == "Cháu xin góp 1 triệu"
    assert (await admin.delete(url)).status_code == 204
    assert (await member.get(f"/api/posts/{post}/comments")).json()["items"] == []
    async with SessionLocal() as db:
        stmt = select(AuditLog).where(AuditLog.action == "comment.deleted")
        (log,) = (await db.execute(stmt)).scalars()
    assert log.before is not None and log.before["body"] == "Cháu xin góp 1 triệu"


async def test_comment_text(admin: AsyncClient, member: AsyncClient) -> None:
    post = await new_post(admin)
    raw = "  Chúc mừng 👨‍👩‍👧\x07\u202e!\r\n\r\n\r\n\r\n<b>x</b>  "
    assert (await say(member, post, raw))["body"] == "Chúc mừng 👨‍👩‍👧!\n\n<b>x</b>"
    sql = "x'); DROP TABLE post_comments CASCADE; --"
    assert (await say(member, post, sql))["body"] == sql  # lưu nguyên văn, không chạy
    for bad in ("", "  \n ", "x" * 2001, "a\x00b"):
        res = await member.post(f"/api/posts/{post}/comments", json={"body": bad})
        assert res.status_code in (400, 422)


async def test_double_click_posts_once(admin: AsyncClient, member: AsyncClient) -> None:
    post = await new_post(admin)
    headers = {"Idempotency-Key": "khoa-binh-luan-1"}
    ids = set()
    for _ in range(2):
        res = await member.post(
            f"/api/posts/{post}/comments", json={"body": "Một lần thôi"}, headers=headers
        )
        assert res.status_code == 201
        ids.add(res.json()["id"])
    assert len(ids) == 1
    assert len((await member.get(f"/api/posts/{post}/comments")).json()["items"]) == 1


async def test_comment_notifications_are_grouped(
    admin: AsyncClient, member: AsyncClient, other: AsyncClient
) -> None:
    post = await new_post(admin)
    await say(member, post, "Một")
    (note,) = await notes()  # chỉ người đăng bài; người bình luận không tự báo mình
    assert note.data["own_post"] is True and note.data["others"] == 0
    await say(member, post, "Hai")
    await say(other, post, "Ba")
    rows = {n.data["own_post"]: n for n in await notes()}
    assert len(await notes()) == 2  # người đăng: gộp một dòng; chau: có người bình luận cùng bài
    assert rows[True].data["others"] == 1
    assert rows[False].data["others"] == 0
    # Đọc rồi mà có bình luận mới thì báo dòng mới.
    async with SessionLocal() as db:
        await db.execute(update(Notification).values(read_at=utcnow()))
        await db.commit()
    await say(other, post, "Bốn")
    assert len(await notes()) == 4


async def test_logged_in_for_a_month_without_visiting(member: AsyncClient) -> None:
    res = await member.post(
        "/api/auth/login", json={"email": "chau@example.com", "password": STRONG_PASSWORD}
    )
    assert f"Max-Age={365 * 86400}" in res.headers["set-cookie"]

    async def idle(days: int) -> None:
        async with SessionLocal() as db:
            seen = utcnow() - timedelta(days=days)
            await db.execute(update(UserSession).values(last_seen_at=seen))
            await db.commit()

    await idle(29)
    assert (await member.get("/api/auth/me")).status_code == 200  # vào lại → tính lại từ đầu
    await idle(29)
    assert (await member.get("/api/auth/me")).status_code == 200
    await idle(31)
    assert (await member.get("/api/auth/me")).status_code == 401


async def test_admin_session_has_shorter_cap(admin: AsyncClient) -> None:
    async with SessionLocal() as db:
        (session,) = (await db.execute(select(UserSession))).scalars()
    assert timedelta(days=89) < session.expires_at - utcnow() < timedelta(days=91)
