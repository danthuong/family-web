import asyncio
import time

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from app.core import security
from app.db.session import SessionLocal
from app.models import AuditLog, User
from app.models.enums import UserStatus
from tests.conftest import STRONG_PASSWORD, last_email, login, make_user, register


async def test_register_sends_verification_and_hides_existing_email(client: AsyncClient) -> None:
    await register(client, "an@example.com")
    first = await last_email("an@example.com", "verify_email")
    assert first and first["context"]["token"]

    # Đăng ký lại cùng email: cùng thông báo, không tạo user mới, gửi thư cảnh báo.
    res = await client.post(
        "/api/auth/register",
        json={"email": "AN@example.com", "password": STRONG_PASSWORD, "full_name": "Kẻ khác"},
    )
    assert res.status_code == 202
    assert await last_email("an@example.com", "already_registered")
    async with SessionLocal() as db:
        assert (await db.execute(select(func.count()).select_from(User))).scalar_one() == 1


async def test_weak_password_rejected(client: AsyncClient) -> None:
    for pw in ("short", "1234567890", "an.example.com.pw", "aaaaaaaaaaaa"):
        res = await client.post(
            "/api/auth/register",
            json={"email": "an.example@example.com", "password": pw, "full_name": "Nguyễn An"},
        )
        assert res.status_code == 422, pw


async def test_unverified_user_can_login_but_not_see_data(client: AsyncClient) -> None:
    await register(client, "binh@example.com")
    assert await login(client, "binh@example.com") == 200
    me = (await client.get("/api/auth/me")).json()
    assert me["email_verified"] is False and me["is_member"] is False
    assert (await client.get("/api/clan")).status_code == 403


async def test_verify_email_then_wait_for_approval(client: AsyncClient) -> None:
    await register(client, "chi@example.com")
    token = (await last_email("chi@example.com", "verify_email"))["context"]["token"]

    assert (await client.post("/api/auth/verify-email", json={"token": token})).status_code == 200
    # Token chỉ dùng một lần.
    assert (await client.post("/api/auth/verify-email", json={"token": token})).status_code == 400

    assert await login(client, "chi@example.com") == 200
    me = (await client.get("/api/auth/me")).json()
    assert me["email_verified"] is True and me["status"] == "pending"
    assert (await client.get("/api/clan")).status_code == 403  # chưa được admin duyệt

    res = await client.post("/api/auth/claim", json={"claim_note": "Con ông Nguyễn Văn A, đời 7"})
    assert res.json()["claim_note"] == "Con ông Nguyễn Văn A, đời 7"


async def test_approved_member_can_see_data(client: AsyncClient) -> None:
    await make_user(client, "dung@example.com")
    assert await login(client, "dung@example.com") == 200
    assert (await client.get("/api/clan")).status_code == 200


async def test_suspended_user_cannot_login(client: AsyncClient) -> None:
    await make_user(client, "em@example.com", status=UserStatus.SUSPENDED)
    assert await login(client, "em@example.com") == 403


async def test_wrong_password_locks_account(client: AsyncClient) -> None:
    await make_user(client, "giang@example.com")
    for _ in range(5):
        assert await login(client, "giang@example.com", "sai-mat-khau-roi") == 401
    # Đang bị khoá: mật khẩu đúng cũng không vào được, thông báo giống hệt.
    res = await client.post(
        "/api/auth/login", json={"email": "giang@example.com", "password": STRONG_PASSWORD}
    )
    assert res.status_code == 401
    unknown = await client.post(
        "/api/auth/login", json={"email": "khongco@example.com", "password": STRONG_PASSWORD}
    )
    assert unknown.json() == res.json()

    assert await last_email("giang@example.com", "account_locked")
    async with SessionLocal() as db:
        actions = (await db.execute(select(AuditLog.action))).scalars().all()
    assert actions.count("auth.login_failed") == 5 and "auth.account_locked" in actions


async def test_parallel_guesses_cannot_beat_lockout(client: AsyncClient) -> None:
    """Mật khẩu được kiểm tra ngoài khoá dòng; đoán song song vẫn phải đếm đúng số lần sai."""
    await make_user(client, "song@example.com")
    body = {"email": "song@example.com", "password": "sai-mat-khau-roi"}
    results = await asyncio.gather(*(client.post("/api/auth/login", json=body) for _ in range(12)))
    assert {r.status_code for r in results} == {401}
    async with SessionLocal() as db:
        user = (await db.execute(select(User).where(User.email == body["email"]))).scalar_one()
        failed = await db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.action == "auth.login_failed", AuditLog.entity_id == str(user.id))
        )
    # Đúng 5 lượt được tính rồi khoá; các lượt còn lại bị từ chối vì đã khoá.
    assert failed == 5 and user.lock_count == 1 and user.locked_until is not None
    assert await login(client, "song@example.com") == 401


async def test_password_check_does_not_block_other_requests(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_user(client, "cham@example.com")

    def slow(password: str, password_hash: str | None) -> tuple[bool, str | None]:
        time.sleep(0.5)
        return True, None

    monkeypatch.setattr(security, "verify_password", slow)
    attempt = asyncio.create_task(login(client, "cham@example.com"))
    await asyncio.sleep(0.1)
    start = time.perf_counter()
    assert (await client.get("/api/health")).status_code == 200
    assert time.perf_counter() - start < 0.3 and not attempt.done()
    assert await attempt == 200


async def test_forgot_and_reset_password_revokes_sessions(client: AsyncClient) -> None:
    await make_user(client, "hoa@example.com")
    assert await login(client, "hoa@example.com") == 200

    res = await client.post("/api/auth/forgot-password", json={"email": "hoa@example.com"})
    assert res.status_code == 202
    unknown = await client.post("/api/auth/forgot-password", json={"email": "ai@example.com"})
    assert unknown.json() == res.json()
    assert await last_email("ai@example.com") is None

    token = (await last_email("hoa@example.com", "reset_password"))["context"]["token"]
    new_pw = "mat-khau-moi-rat-dai"
    res = await client.post("/api/auth/reset-password", json={"token": token, "password": new_pw})
    assert res.status_code == 200
    assert (await client.get("/api/auth/me")).status_code == 401  # phiên cũ đã bị thu hồi
    assert await last_email("hoa@example.com", "password_changed")

    again = await client.post("/api/auth/reset-password", json={"token": token, "password": new_pw})
    assert again.status_code == 400
    assert await login(client, "hoa@example.com") == 401
    assert await login(client, "hoa@example.com", new_pw) == 200


async def test_change_password_keeps_current_session_only(client: AsyncClient) -> None:
    await make_user(client, "khanh@example.com")
    assert await login(client, "khanh@example.com") == 200
    other_cookies = dict(client.cookies)
    assert await login(client, "khanh@example.com") == 200

    res = await client.post(
        "/api/auth/change-password",
        json={"current_password": STRONG_PASSWORD, "new_password": "mot-mat-khau-khac-han"},
    )
    assert res.status_code == 200
    assert (await client.get("/api/auth/me")).status_code == 200
    client.cookies.clear()
    client.cookies.update(other_cookies)
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_logout(client: AsyncClient) -> None:
    await make_user(client, "lan@example.com")
    assert await login(client, "lan@example.com") == 200
    assert (await client.post("/api/auth/logout")).status_code == 200
    assert (await client.get("/api/auth/me")).status_code == 401


async def test_register_rate_limited(client: AsyncClient) -> None:
    for i in range(5):
        await register(client, f"user{i}@example.com")
    res = await client.post(
        "/api/auth/register",
        json={"email": "user9@example.com", "password": STRONG_PASSWORD, "full_name": "Bot Bot"},
    )
    assert res.status_code == 429
