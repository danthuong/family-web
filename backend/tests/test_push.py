"""Thông báo đẩy: đăng ký thiết bị, gửi khi có bản tin, dọn thiết bị đã tắt."""

import base64
import json
import os
from collections.abc import AsyncIterator
from typing import Any

import http_ece
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from httpx import AsyncClient
from sqlalchemy import delete, select, update

from app import worker
from app.cli import create_admin
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models import Job, PushSubscription, User
from app.models.enums import UserStatus
from app.services import push
from tests.conftest import STRONG_PASSWORD, enable_test_totp, login, make_user
from tests.test_admin_users import new_client
from tests.test_posts import POST

FCM = "https://fcm.googleapis.com/fcm/send/"


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def device(name: str = "a") -> dict[str, str]:
    key = ec.generate_private_key(ec.SECP256R1()).public_key()
    point = key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return {"endpoint": FCM + name, "p256dh": b64(point), "auth": b64(os.urandom(16))}


async def subs() -> list[PushSubscription]:
    async with SessionLocal() as db:
        stmt = select(PushSubscription).order_by(PushSubscription.endpoint)
        return list((await db.execute(stmt)).scalars())


async def push_jobs() -> list[dict[str, Any]]:
    async with SessionLocal() as db:
        stmt = select(Job.payload).where(Job.kind == push.JOB_KIND, Job.done_at.is_(None))
        return list((await db.execute(stmt.order_by(Job.id))).scalars())


async def subscribe(client: AsyncClient, name: str = "a") -> dict[str, str]:
    body = device(name)
    res = await client.post("/api/notifications/push/subscribe", json=body)
    assert res.status_code == 204, res.text
    return body


@pytest.fixture(autouse=True)
def vapid(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "vapid_private_key", push.new_private_key())


@pytest.fixture
async def member() -> AsyncIterator[AsyncClient]:
    async with new_client() as c:
        await make_user(c, "chau@example.com")
        assert await login(c, "chau@example.com") == 200
        yield c


@pytest.fixture
async def admin() -> AsyncIterator[AsyncClient]:
    await create_admin("admin1@example.com", "Trưởng Họ Một", STRONG_PASSWORD)
    await enable_test_totp("admin1@example.com")
    async with new_client() as c:
        assert await login(c, "admin1@example.com") == 200
        yield c


async def test_off_when_not_configured(
    member: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    key = (await member.get("/api/notifications/push")).json()["public_key"]
    assert len(base64.urlsafe_b64decode(key + "=")) == 65
    monkeypatch.setattr(get_settings(), "vapid_private_key", "")
    assert (await member.get("/api/notifications/push")).json() == {"public_key": None}
    res = await member.post("/api/notifications/push/subscribe", json=device())
    assert res.status_code == 503


async def test_requires_login(client: AsyncClient) -> None:
    assert (await client.get("/api/notifications/push")).status_code == 401
    res = await client.post("/api/notifications/push/subscribe", json=device())
    assert res.status_code == 401


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/x",
        "https://127.0.0.1/x",
        "https://db:5432/x",
        "https://169.254.169.254/latest/meta-data",
        "https://fcm.googleapis.com.evil.example/x",
        "https://fcm.googleapis.com@evil.example/x",
        "https://evil.example/#fcm.googleapis.com",
        "https://evil.example\\@fcm.googleapis.com/x",
        "https://fcm.googleapis.com:8443/x",
        "https://evilpush.apple.com/x",
        "https://[::1/x",
    ],
)
async def test_rejects_foreign_endpoint(member: AsyncClient, endpoint: str) -> None:
    res = await member.post(
        "/api/notifications/push/subscribe", json={**device(), "endpoint": endpoint}
    )
    assert res.status_code == 422
    assert await subs() == []


@pytest.mark.parametrize(
    "endpoint",
    [
        FCM + "x",
        "https://web.push.apple.com/x",
        "https://updates.push.services.mozilla.com/wpush/v2/x",
        "https://wns2-sg2p.notify.windows.com/w/?token=x",
    ],
)
def test_accepts_real_services(endpoint: str) -> None:
    assert push.endpoint_allowed(endpoint)


async def test_rejects_bad_keys(member: AsyncClient) -> None:
    for bad in ({"p256dh": b64(b"x" * 64)}, {"auth": "!!!"}, {"auth": b64(b"x" * 15)}):
        res = await member.post("/api/notifications/push/subscribe", json={**device(), **bad})
        assert res.status_code == 422, bad


async def test_subscribe_twice_and_change_owner(member: AsyncClient) -> None:
    await subscribe(member)
    await subscribe(member)
    assert len(await subs()) == 1
    # Người khác đăng nhập trên cùng máy: thông báo chuyển sang người đó.
    async with new_client() as other:
        await make_user(other, "em@example.com")
        assert await login(other, "em@example.com") == 200
        body = await subscribe(other)
        rows = await subs()
        assert len(rows) == 1 and rows[0].p256dh == body["p256dh"]
        # Chủ cũ không tắt/gửi thử được thiết bị nay thuộc người khác.
        old = {"endpoint": body["endpoint"]}
        await member.post("/api/notifications/push/unsubscribe", json=old)
        assert len(await subs()) == 1
        assert (await member.post("/api/notifications/push/test", json=old)).status_code == 404
        await other.post("/api/notifications/push/unsubscribe", json=old)
        assert await subs() == []


async def test_device_limit(member: AsyncClient) -> None:
    for i in range(push.MAX_DEVICES + 2):
        await subscribe(member, f"{i:02}")
    names = [s.endpoint.removeprefix(FCM) for s in await subs()]
    assert names == [f"{i:02}" for i in range(2, push.MAX_DEVICES + 2)]  # bỏ máy cũ nhất


async def test_publish_sends_to_members(admin: AsyncClient, member: AsyncClient) -> None:
    await subscribe(admin, "admin")
    await subscribe(member, "chau")
    async with new_client() as locked:
        await make_user(locked, "khoa@example.com")
        assert await login(locked, "khoa@example.com") == 200
        await subscribe(locked, "khoa")
    async with SessionLocal() as db:
        stmt = update(User).where(User.email == "khoa@example.com")
        await db.execute(stmt.values(status=UserStatus.SUSPENDED))
        await db.commit()

    draft = (await admin.post("/api/admin/posts", json={**POST, "publish": False})).json()
    assert await push_jobs() == []  # nháp thì chưa báo
    await admin.put(f"/api/admin/posts/{draft['id']}", json=POST)
    jobs = await push_jobs()
    target = next(s for s in await subs() if s.endpoint.endswith("chau"))
    assert [j["ids"] for j in jobs] == [[str(target.id)]]  # không gửi người đăng, tài khoản khoá
    msg = jobs[0]["message"]
    assert "Họp họ cuối năm" in msg["title"]
    assert msg["body"] == "20/01/2099 · Nhà Thờ Họ\nMời bà con về nhà thờ họ."
    assert msg["url"] == f"/news/{draft['id']}"

    await admin.put(f"/api/admin/posts/{draft['id']}", json={**POST, "title": "Sửa tiêu đề"})
    assert len(await push_jobs()) == 1  # sửa bài không báo lại
    res = await admin.post("/api/admin/posts", json={**POST, "notify": False})
    assert res.status_code == 201
    assert len(await push_jobs()) == 1


async def test_password_change_stops_other_devices(member: AsyncClient) -> None:
    await subscribe(member, "may-nay")
    async with new_client() as other:
        assert await login(other, "chau@example.com") == 200
        await subscribe(other, "may-khac")
    res = await member.post(
        "/api/auth/change-password",
        json={"current_password": STRONG_PASSWORD, "new_password": "mot-mat-khau-khac-hẳn"},
    )
    assert res.status_code in (200, 204), res.text
    assert [s.endpoint for s in await subs()] == [FCM + "may-nay"]


async def test_batch_cleans_and_retries(
    member: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("gone", "ok", "retry"):
        await subscribe(member, name)
    sent: list[str] = []

    def fake(sub: PushSubscription, data: str) -> push.Result:
        name = sub.endpoint.removeprefix(FCM)
        sent.append(name)
        return name  # type: ignore[return-value]

    monkeypatch.setattr(push, "_send_one", fake)
    ids = {s.endpoint.removeprefix(FCM): str(s.id) for s in await subs()}
    msg = push.message("t", "b", "/news", "x")
    async with SessionLocal() as db:
        await db.execute(delete(Job))
        push._enqueue(db, [s.id for s in await subs()], msg)
        await db.commit()
    assert await worker.run_one("general")  # đi qua đúng worker thật
    assert sorted(sent) == ["gone", "ok", "retry"]
    assert [s.endpoint for s in await subs()] == [FCM + "ok", FCM + "retry"]
    (again,) = await push_jobs()
    assert again == {"ids": [ids["retry"]], "message": msg, "attempt": 2}

    # Hết lượt thì thôi, không gửi mãi.
    async with SessionLocal() as db:
        await db.execute(delete(Job))
        await db.commit()
    await push.send_batch({**again, "attempt": push.MAX_TRIES})
    assert await push_jobs() == []


class FakeResponse:
    def __init__(self, status_code: int) -> None:
        self.status_code = status_code
        self.reason = self.text = ""
        self.headers: dict[str, str] = {}


@pytest.mark.parametrize(
    ("code", "expected"),
    [(201, "ok"), (404, "gone"), (410, "gone"), (429, "retry"), (503, "retry"), (302, "failed")],
)
def test_real_encryption_and_status(
    monkeypatch: pytest.MonkeyPatch, code: int, expected: str
) -> None:
    """Chạy đúng thư viện mã hoá; chỉ thay chỗ gửi ra mạng, rồi giải mã như trình duyệt."""
    private = ec.generate_private_key(ec.SECP256R1())
    point = private.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    secret = os.urandom(16)
    calls: list[tuple[str, dict[str, Any]]] = []

    def fake(self: Any, method: str, url: str, **kwargs: Any) -> FakeResponse:
        calls.append((url, kwargs))
        return FakeResponse(code)

    monkeypatch.setattr("requests.Session.request", fake)
    sub = PushSubscription(endpoint=FCM + "x", p256dh=b64(point), auth=b64(secret))
    data = json.dumps({"title": "Họp họ"}, ensure_ascii=False)
    assert push._send_one(sub, data) == expected
    ((url, kwargs),) = calls
    assert url == FCM + "x"
    assert kwargs["allow_redirects"] is False and kwargs["timeout"] == 10
    headers = {k.lower(): v for k, v in kwargs["headers"].items()}
    assert headers["ttl"] == str(push.TTL)
    assert headers["authorization"].startswith("vapid ")
    plain = http_ece.decrypt(
        kwargs["data"], private_key=private, auth_secret=secret, version="aes128gcm"
    )
    assert json.loads(plain) == {"title": "Họp họ"}


async def test_send_test_to_own_device(member: AsyncClient) -> None:
    body = await subscribe(member)
    endpoint = {"endpoint": body["endpoint"]}
    assert (await member.post("/api/notifications/push/test", json=endpoint)).status_code == 202
    assert len(await push_jobs()) == 1
