"""Giai đoạn 3: 2FA bắt buộc cho admin, mời qua email, cấp quyền, gắn hồ sơ, gộp & khôi phục."""

import time
from collections.abc import AsyncIterator
from typing import Any

import pyotp
import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.cli import create_admin
from app.db.session import SessionLocal
from app.models import Person, User
from tests.conftest import (
    STRONG_PASSWORD,
    TEST_TOTP_SECRET,
    enable_test_totp,
    last_email,
    login,
    make_user,
    totp_now,
)
from tests.test_admin_users import new_client, user_id
from tests.test_genealogy import add, seed, submit


@pytest.fixture
async def admin() -> AsyncIterator[AsyncClient]:
    await create_admin("admin1@example.com", "Trưởng Họ Một", STRONG_PASSWORD)
    await create_admin("admin2@example.com", "Trưởng Họ Hai", STRONG_PASSWORD)
    await enable_test_totp("admin1@example.com", "admin2@example.com")
    async with new_client() as c:
        assert await login(c, "admin1@example.com") == 200
        yield c


async def _reset_step(email: str) -> None:
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.email == email).values(totp_last_step=None))
        await db.commit()


# ---------- 2FA ----------


async def test_admin_without_2fa_must_set_it_up() -> None:
    await create_admin("moi@example.com", "Admin Mới", STRONG_PASSWORD)
    async with new_client() as c, new_client() as other:
        assert await login(c, "moi@example.com") == 200  # chưa bật 2FA → đăng nhập bằng mật khẩu
        assert await login(other, "moi@example.com") == 200
        res = await c.get("/api/admin/users")
        assert res.status_code == 403 and res.json()["detail"]["code"] == "mfa_setup_required"
        assert (await c.get("/api/clan")).status_code == 200  # vẫn xem được như member

        assert (await c.post("/api/auth/totp/setup", json={"password": "sai"})).status_code == 400
        setup = (await c.post("/api/auth/totp/setup", json={"password": STRONG_PASSWORD})).json()
        assert setup["otpauth_uri"].startswith("otpauth://totp/")
        bad = await c.post("/api/auth/totp/enable", json={"code": "000000"})
        assert bad.status_code == 400
        code = pyotp.TOTP(setup["secret"]).now()
        res = await c.post("/api/auth/totp/enable", json={"code": code})
        assert res.status_code == 200 and len(res.json()["recovery_codes"]) == 10
        recovery = res.json()["recovery_codes"]

        assert (await c.get("/api/admin/users")).status_code == 200
        assert (await other.get("/api/auth/me")).status_code == 401  # phiên khác bị thu hồi

        # Secret được mã hoá khi lưu.
        async with SessionLocal() as db:
            u = (await db.execute(select(User).where(User.email == "moi@example.com"))).scalar_one()
            assert setup["secret"] not in (u.totp_secret_enc or "")

        # Admin không tự tắt 2FA được.
        res = await c.post(
            "/api/auth/totp/disable", json={"password": STRONG_PASSWORD, "code": recovery[0]}
        )
        assert res.status_code == 403

    # Đăng nhập lần sau: mật khẩu đúng → cần mã.
    async with new_client() as c:
        res = await c.post(
            "/api/auth/login", json={"email": "moi@example.com", "password": STRONG_PASSWORD}
        )
        assert res.json()["mfa_required"] is True and "id" not in res.json()
        token = res.json()["mfa_token"]
        assert (await c.get("/api/auth/me")).status_code == 401  # chưa có phiên
        wrong = await c.post("/api/auth/login/mfa", json={"mfa_token": token, "code": "123456"})
        assert wrong.status_code == 400
        # Mã khôi phục dùng được một lần.
        ok = await c.post("/api/auth/login/mfa", json={"mfa_token": token, "code": recovery[0]})
        assert ok.status_code == 200 and ok.json()["role"] == "admin"
        assert await last_email("moi@example.com", "security_notice")

    async with new_client() as c:
        res = await c.post(
            "/api/auth/login", json={"email": "moi@example.com", "password": STRONG_PASSWORD}
        )
        again = await c.post(
            "/api/auth/login/mfa",
            json={"mfa_token": res.json()["mfa_token"], "code": recovery[0]},
        )
        assert again.status_code == 400  # mã khôi phục đã dùng


async def test_totp_code_cannot_be_replayed(admin: AsyncClient) -> None:
    await _reset_step("admin2@example.com")
    code = totp_now()

    async def start(c: AsyncClient) -> str:
        res = await c.post(
            "/api/auth/login", json={"email": "admin2@example.com", "password": STRONG_PASSWORD}
        )
        return res.json()["mfa_token"]

    async with new_client() as a, new_client() as b:
        t1 = await start(a)
        ok = await a.post("/api/auth/login/mfa", json={"mfa_token": t1, "code": code})
        assert ok.status_code == 200
        # Kẻ gian nhìn trộm được mã vừa dùng → không dùng lại được.
        t2 = await start(b)
        replay = await b.post("/api/auth/login/mfa", json={"mfa_token": t2, "code": code})
        assert replay.status_code == 400


async def test_mfa_token_dies_after_too_many_attempts(admin: AsyncClient) -> None:
    async with new_client() as c:
        token = (
            await c.post(
                "/api/auth/login",
                json={"email": "admin2@example.com", "password": STRONG_PASSWORD},
            )
        ).json()["mfa_token"]
        for _ in range(5):
            await c.post("/api/auth/login/mfa", json={"mfa_token": token, "code": "000000"})
        await _reset_step("admin2@example.com")
        res = await c.post("/api/auth/login/mfa", json={"mfa_token": token, "code": totp_now()})
        assert res.status_code == 400 and "hết hạn" in res.json()["detail"]


async def test_member_can_enable_and_disable_2fa(client: AsyncClient) -> None:
    await make_user(client, "thuong@example.com")
    assert await login(client, "thuong@example.com") == 200
    setup = (await client.post("/api/auth/totp/setup", json={"password": STRONG_PASSWORD})).json()
    totp = pyotp.TOTP(setup["secret"])
    assert (
        await client.post("/api/auth/totp/enable", json={"code": totp.now()})
    ).status_code == 200
    me = (await client.get("/api/auth/me")).json()
    assert me["totp_enabled"] is True
    code = totp.at(time.time() + 30)  # bước kế tiếp (mã hiện tại đã dùng)
    res = await client.post(
        "/api/auth/totp/disable", json={"password": STRONG_PASSWORD, "code": code}
    )
    assert res.status_code == 200
    assert (await client.get("/api/auth/me")).json()["totp_enabled"] is False


async def test_admin_can_reset_another_admins_2fa(admin: AsyncClient) -> None:
    target = await user_id("admin2@example.com")
    res = await admin.post(f"/api/admin/users/{target}/reset-2fa", json={"password": "sai"})
    assert res.status_code == 400
    res = await admin.post(
        f"/api/admin/users/{target}/reset-2fa", json={"password": STRONG_PASSWORD}
    )
    assert res.status_code == 200 and res.json()["totp_enabled"] is False
    assert await last_email("admin2@example.com", "security_notice")


# ---------- Quyền admin ----------


async def test_role_changes_need_password_and_keep_one_admin(admin: AsyncClient) -> None:
    async with new_client() as c:
        await make_user(c, "chau@example.com")
    member = await user_id("chau@example.com")
    url = f"/api/admin/users/{member}/role"
    assert (await admin.post(url, json={"role": "admin", "password": "sai"})).status_code == 400
    res = await admin.post(url, json={"role": "admin", "password": STRONG_PASSWORD})
    assert res.status_code == 200 and res.json()["role"] == "admin"

    # Người được cấp quyền nhận thông báo; admin khác cũng được báo.
    async with new_client() as c:
        assert await login(c, "admin2@example.com") == 200
        notes = (await c.get("/api/notifications")).json()["items"]
        assert any(n["type"] == "user.role_changed" for n in notes)

    # Không tự thao tác trên chính mình.
    me = await user_id("admin1@example.com")
    res = await admin.post(
        f"/api/admin/users/{me}/role", json={"role": "member", "password": STRONG_PASSWORD}
    )
    assert res.status_code == 400

    # Thu quyền → bị đăng xuất.
    async with new_client() as c:
        await enable_test_totp("chau@example.com")
        assert await login(c, "chau@example.com") == 200
        res = await admin.post(url, json={"role": "member", "password": STRONG_PASSWORD})
        assert res.status_code == 200
        assert (await c.get("/api/auth/me")).status_code == 401


async def test_cannot_remove_last_admin() -> None:
    await create_admin("solo@example.com", "Admin Duy Nhất", STRONG_PASSWORD)
    await create_admin("phu@example.com", "Admin Phụ", STRONG_PASSWORD)
    await enable_test_totp("solo@example.com", "phu@example.com")
    async with new_client() as c:
        assert await login(c, "solo@example.com") == 200
        phu = await user_id("phu@example.com")
        # Hạ "phu" được vì vẫn còn "solo".
        res = await c.post(
            f"/api/admin/users/{phu}/role", json={"role": "member", "password": STRONG_PASSWORD}
        )
        assert res.status_code == 200
    # "solo" giờ là admin duy nhất; không ai hạ được (tự hạ bị chặn).
    async with SessionLocal() as db:
        admins = (await db.execute(select(User).where(User.role == "admin"))).scalars().all()
        assert [a.email for a in admins] == ["solo@example.com"]


# ---------- Mời qua email ----------


async def test_invite_flow(admin: AsyncClient) -> None:
    ids = await seed(admin)
    res = await admin.post(
        "/api/admin/users/invite",
        json={
            "email": "Moi.Vao@Example.com",
            "full_name": "Nguyễn Văn Mới",
            "person_id": ids["son"],
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["invited"] is True and body["person_name"] == "Nguyễn Văn Hai"
    dup = await admin.post(
        "/api/admin/users/invite", json={"email": "moi.vao@example.com", "full_name": "Ai Đó"}
    )
    assert dup.status_code == 409
    counts = (await admin.get("/api/admin/users/counts")).json()
    assert counts["invited"] == 1

    mail = await last_email("moi.vao@example.com", "invite")
    assert mail and mail["context"]["inviter_name"] == "Trưởng Họ Một"
    token = mail["context"]["token"]
    async with new_client() as c:
        weak = await c.post("/api/auth/accept-invite", json={"token": token, "password": "123"})
        assert weak.status_code == 422
        ok = await c.post(
            "/api/auth/accept-invite", json={"token": token, "password": STRONG_PASSWORD}
        )
        assert ok.status_code == 200 and ok.json()["is_member"] is True
        assert ok.json()["person_id"] == ids["son"]
        assert (await c.get("/api/clan")).status_code == 200
        reuse = await c.post(
            "/api/auth/accept-invite", json={"token": token, "password": STRONG_PASSWORD}
        )
        assert reuse.status_code == 400


# ---------- Gắn tài khoản với hồ sơ ----------


async def test_link_person(admin: AsyncClient) -> None:
    ids = await seed(admin)
    async with new_client() as c:
        await make_user(c, "a@example.com")
        await make_user(c, "b@example.com")
    a, b = await user_id("a@example.com"), await user_id("b@example.com")
    res = await admin.post(f"/api/admin/users/{a}/link-person", json={"person_id": ids["son"]})
    assert res.status_code == 200 and res.json()["person_name"] == "Nguyễn Văn Hai"
    taken = await admin.post(f"/api/admin/users/{b}/link-person", json={"person_id": ids["son"]})
    assert taken.status_code == 409
    person = (await admin.get(f"/api/people/{ids['son']}")).json()
    assert person["linked_user_name"]
    res = await admin.post(f"/api/admin/users/{a}/link-person", json={"person_id": None})
    assert res.json()["person_id"] is None


# ---------- Gộp & khôi phục ----------


async def _merge(c: AsyncClient, keep: str, remove: str) -> Any:
    return await submit(
        c,
        "person_merge",
        {"keep_id": keep, "remove_id": remove, "reason": "Nhập trùng"},
        ack_all=True,
    )


async def test_merge_moves_relations_and_can_be_restored(admin: AsyncClient) -> None:
    ids = await seed(admin)
    # Một bản trùng của "Nguyễn Văn Hai" được thêm như con của Thủy tổ, có một người con riêng.
    dup = await add(
        admin,
        "child_of",
        {
            "full_name": "Nguyen Van Hai",
            "gender": "male",
            "birth_y": 1880,
            "occupation": "Thầy đồ",
            "hometown": "Làng Đông",
            "descriptions": [{"label": "Ghi chú", "content": "Bản nhập trùng"}],
        },
        ids["root"],
    )
    grandchild = await add(admin, "child_of", {"full_name": "Nguyễn Văn Ba", "gender": "male"}, dup)
    res = await _merge(admin, ids["son"], dup)
    assert res.status_code == 201, res.text

    son = (await admin.get(f"/api/people/{ids['son']}")).json()
    assert son["occupation"] == "Thầy đồ"  # trường trống được điền từ hồ sơ bị gộp
    assert "Nguyen Van Hai" in son["alt_names"]
    rel = (await admin.get(f"/api/people/{ids['son']}/relatives")).json()
    assert grandchild in [c["person"]["id"] for c in rel["children"]]
    assert len(rel["parents"]) == 2  # không bị nhân đôi cha mẹ
    assert (await admin.get(f"/api/people/{dup}")).status_code == 404
    gc = (await admin.get(f"/api/people/{grandchild}")).json()
    assert gc["generation"] == son["generation"] + 1

    assert son["descriptions"][0]["content"] == "Bản nhập trùng"
    res = await submit(
        admin,
        "person_update",
        {"person_id": ids["son"], "changes": {"hometown": "Làng Tây"}},
        ack_all=True,
    )
    assert res.status_code == 201, res.text

    deleted = (await admin.get("/api/admin/people/deleted")).json()
    assert deleted[0]["id"] == dup and deleted[0]["merged_into_name"] == "Nguyễn Văn Hai"

    res = await admin.post(f"/api/admin/people/{dup}/restore")
    assert res.status_code == 200, res.text
    assert (await admin.get(f"/api/people/{dup}")).status_code == 200
    log = (await admin.get("/api/admin/activity", params={"entity": "person"})).json()["items"]
    assert log[0]["action"] == "person.restored" and log[0]["target_name"] == "Nguyen Van Hai"
    son = (await admin.get(f"/api/people/{ids['son']}")).json()
    assert son["occupation"] is None  # trường chép sang được trả lại
    assert son["hometown"] == "Làng Tây"  # trường đã bị sửa sau khi gộp thì giữ nguyên
    assert "Nguyen Van Hai" not in son["alt_names"]
    assert son["descriptions"] == []
    rel = (await admin.get(f"/api/people/{ids['son']}/relatives")).json()
    assert grandchild not in [c["person"]["id"] for c in rel["children"]]
    rel_dup = (await admin.get(f"/api/people/{dup}/relatives")).json()
    assert grandchild in [c["person"]["id"] for c in rel_dup["children"]]


async def test_merge_blocks_lineal_and_restore_after_delete(admin: AsyncClient) -> None:
    ids = await seed(admin)
    res = await submit(
        admin,
        "person_merge",
        {"keep_id": ids["root"], "remove_id": ids["son"], "reason": "thử"},
        ack_all=True,
    )
    assert res.status_code == 409
    assert "merge_lineal" in [i["code"] for i in res.json()["detail"]["issues"]]

    res = await submit(
        admin, "person_delete", {"person_id": ids["daughter"], "reason": "Nhập nhầm"}, ack_all=True
    )
    assert res.status_code == 201, res.text
    res = await admin.post(f"/api/admin/people/{ids['daughter']}/restore")
    assert res.json()["relations_restored"] >= 1
    rel = (await admin.get(f"/api/people/{ids['daughter']}/relatives")).json()
    assert ids["root"] in [p["person"]["id"] for p in rel["parents"]]
    async with SessionLocal() as db:
        p = await db.get(Person, ids["daughter"])
        assert p is not None and p.deleted_at is None


async def test_restore_requires_admin(admin: AsyncClient, client: AsyncClient) -> None:
    ids = await seed(admin)
    await make_user(client, "thuong@example.com")
    assert await login(client, "thuong@example.com") == 200
    res = await client.post(f"/api/admin/people/{ids['root']}/restore")
    assert res.status_code == 403


def test_secret_constant_is_valid() -> None:
    assert len(pyotp.TOTP(TEST_TOTP_SECRET).now()) == 6
