"""Tấn công thử mọi ô nhập: SQL injection, ký tự không lưu được, số quá lớn, ký tự đại diện LIKE.

Mỗi ô (kể cả lồng trong payload) lần lượt bị thay bằng từng chuỗi tấn công. Yêu cầu: không bao giờ
lỗi 500, câu SQL chèn vào không chạy (không ngủ, không mất bảng), dữ liệu được lưu nguyên văn.
"""

import copy
import json
import time
import uuid
from collections.abc import AsyncIterator, Iterator
from typing import Any
from urllib.parse import quote

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text

from app.core.text import has_unstorable_text
from app.db.session import SessionLocal
from app.main import app
from app.models import Person
from tests.conftest import STRONG_PASSWORD
from tests.test_genealogy import add, admin, member, seed, submit  # noqa: F401 — fixture

SLEEP = 3
SQL = {
    "or": "' OR '1'='1' --",
    "drop": "x'); DROP TABLE persons CASCADE; --",
    "union": "' UNION SELECT password_hash FROM users --",
    "sleep": f"'||(SELECT pg_sleep({SLEEP}))||'",
    "dollar": f"$$; SELECT pg_sleep({SLEEP}); $$",
    "bind": ":q $1 %(x)s {0} %s",
}
UNSTORABLE = {"nul": "ab\x00cd", "surrogate": "ab\ud800cd"}
Path = tuple[str | int, ...]


def _leaves(node: Any, path: Path = ()) -> Iterator[Path]:
    if isinstance(node, dict):
        for k, v in node.items():
            yield from _leaves(v, (*path, k))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from _leaves(v, (*path, i))
    elif isinstance(node, str):
        yield path


def _with(body: Any, path: Path, value: Any) -> Any:
    out = copy.deepcopy(body)
    node = out
    for k in path[:-1]:
        node = node[k]
    node[path[-1]] = value
    return out


class Attacker:
    """Gửi JSON thô (httpx tự mã hoá sẽ từ chối surrogate), coi lỗi 500 là phản hồi để đếm."""

    def __init__(self, c: AsyncClient) -> None:
        self.http = AsyncClient(
            transport=ASGITransport(app=app, raise_app_exceptions=False),
            base_url="http://test",
            headers={"X-CSRF-Protection": "1", "Content-Type": "application/json"},
            cookies=c.cookies,
        )
        self.failures: list[str] = []

    async def send(self, method: str, url: str, label: str, body: Any = None) -> Any:
        async with SessionLocal() as db:
            await db.execute(text("DELETE FROM rate_limit_buckets"))
            await db.commit()
        start = time.monotonic()
        res = await self.http.request(
            method, url, content=None if body is None else json.dumps(body)
        )
        if res.status_code >= 500:
            self.failures.append(f"{res.status_code} {method} {url} [{label}]")
        if time.monotonic() - start > SLEEP - 0.2:
            self.failures.append(f"SQL đã chạy? {method} {url} [{label}] trả lời quá chậm")
        return res


@pytest.fixture
async def as_admin(admin: AsyncClient) -> AsyncIterator[Attacker]:  # noqa: F811
    a = Attacker(admin)
    yield a
    await a.http.aclose()


@pytest.fixture
async def as_member(member: AsyncClient) -> AsyncIterator[Attacker]:  # noqa: F811
    a = Attacker(member)
    yield a
    await a.http.aclose()


async def _person_count() -> int:
    async with SessionLocal() as db:
        return (await db.execute(select(func.count()).select_from(Person))).scalar_one()


PERSON = {
    "full_name": "Đào Văn Thử",
    "nickname": "Tư",
    "taboo_name": "Phúc",
    "alt_names": ["Đào Tư"],
    "gender": "male",
    "birth_place": "Hà Nội",
    "hometown": "Hải Dương",
    "residence": "Hà Nội",
    "burial_place": "Hải Dương",
    "occupation": "Kỹ sư",
    "phone": "0912345678",
    "email": "a@example.com",
    "address": "Số 1",
    "bio_md": "Tiểu sử",
    "education": [{"level": "bachelor", "school": "Bách khoa", "major": "Điện", "note": "n"}],
    "descriptions": [{"label": "Công tác", "content": "Nội dung"}],
}
POST = {
    "title": "Tin thử",
    "category": "news",
    "excerpt": "Tóm tắt",
    "body_md": "Nội dung",
    "event_date": "2026-01-01",
    "event_place": "Hải Phòng",
}


async def test_every_form_field(
    admin: AsyncClient,  # noqa: F811
    as_admin: Attacker,
    as_member: Attacker,
) -> None:
    ids = await seed(admin)
    some = str(uuid.uuid4())

    def req(kind: str, payload: dict[str, Any]) -> dict[str, Any]:
        return {"kind": kind, "payload": payload, "note": "Ghi chú", "acknowledged": ["a:b"]}

    create = req(
        "person_create",
        {"person": PERSON, "relation": {"type": "child_of", "person_id": ids["root"]}},
    )
    requests = [
        create,
        req("person_update", {"person_id": ids["son"], "changes": PERSON}),
        req("person_delete", {"person_id": ids["son"], "reason": "Nhập nhầm"}),
        req("person_merge", {"keep_id": ids["son"], "remove_id": ids["wife"], "reason": "Trùng"}),
        req("account_link", {"person_id": ids["son"]}),
        req(
            "relation_create",
            {
                "relation": {
                    "type": "parent_child",
                    "parent_id": ids["son"],
                    "child_id": ids["wife"],
                    "kind": "biological",
                }
            },
        ),
        req("post_create", POST),
        req("media_upload", {"items": [{"media_id": some, "caption": "Ảnh"}], "person_ids": []}),
    ]
    forms: list[tuple[Attacker, str, str, dict[str, Any], set[int]]] = [
        # 404: đề xuất dùng ảnh không tồn tại.
        *((as_member, "POST", "/api/requests", b, {201, 409, 404}) for b in requests),
        (
            as_member,
            "POST",
            "/api/requests/check",
            {"kind": "person_create", "payload": create["payload"]},
            {200},
        ),
        (as_admin, "POST", "/api/admin/posts", POST, {201}),
        (
            as_admin,
            "PUT",
            "/api/admin/clan",
            {
                "name": "Họ Đào",
                "intro_md": "Giới thiệu",
                "ancestral_hall_address": "Hải Dương",
                "tagline": "Câu đối",
                "origin_place": "Hải Dương",
                "ancestor_memorial": "10/3",
                "contact_name": "Đào Văn A",
                "contact_phone": "0912345678",
            },
            {200},
        ),
        (
            as_member,
            "POST",
            "/api/media/uploads",
            {"filename": "a.jpg", "content_type": "image/jpeg", "size": 100},
            {201},
        ),
        # Bản ghi không tồn tại: vẫn phải qua kiểm tra body trước.
        (as_admin, "POST", f"/api/admin/requests/{some}/approve", {"note": "a"}, {404}),
        (as_admin, "POST", f"/api/admin/requests/{some}/reject", {"note": "a"}, {404}),
        (as_admin, "POST", f"/api/admin/users/{some}/reject", {"note": "a"}, {404}),
        (as_admin, "PATCH", f"/api/admin/media/{some}", {"caption": "a"}, {404}),
        (
            as_member,
            "POST",
            "/api/auth/change-password",
            {"current_password": "sai", "new_password": STRONG_PASSWORD + "2"},
            {400},
        ),
        (
            as_member,
            "POST",
            "/api/auth/login",
            {"email": "khong-co@example.com", "password": "sai"},
            {401},
        ),
        (
            as_member,
            "POST",
            "/api/auth/login/mfa",
            {"mfa_token": "0123456789ab", "code": "123456"},
            {400},
        ),
        (
            as_member,
            "POST",
            "/api/auth/register",
            {"email": "moi@example.com", "password": STRONG_PASSWORD, "full_name": "Đào B"},
            {202},
        ),
        (as_member, "POST", "/api/auth/forgot-password", {"email": "moi@example.com"}, {202}),
        (
            as_member,
            "POST",
            "/api/auth/reset-password",
            {"token": "0123456789ab", "password": STRONG_PASSWORD},
            {400},
        ),
        (as_member, "POST", "/api/auth/verify-email", {"token": "0123456789ab"}, {400}),
        (
            as_member,
            "POST",
            "/api/auth/accept-invite",
            {"token": "0123456789ab", "password": STRONG_PASSWORD},
            {400},
        ),
        (as_member, "POST", "/api/auth/claim", {"claim_note": "Con ông A"}, {409}),
        (as_member, "POST", "/api/auth/totp/setup", {"password": "sai"}, {400}),
    ]

    before = await _person_count()
    for who, method, url, body, expected in forms:
        base = await who.send(method, url, "gốc", body)
        # Dữ liệu gốc phải tới được phần xử lý, nếu không thì bài thử chỉ chạm lớp kiểm tra.
        assert base.status_code in expected, f"{method} {url}: {base.status_code} {base.text}"
        for path in _leaves(body):
            for name, attack in {**SQL, **UNSTORABLE}.items():
                label = f"{body.get('kind', '')} {'.'.join(map(str, path))} ← {name}"
                res = await who.send(method, url, label, _with(body, path, attack))
                if name in UNSTORABLE and res.status_code != 422:
                    who.failures.append(f"nhận ký tự hỏng: {method} {url} [{label}]")
        for bad in UNSTORABLE.values():  # tên trường cũng do client đặt
            await who.send(method, url, "khoá lạ", {**body, bad: "x"})

    assert as_admin.failures + as_member.failures == []
    assert await _person_count() == before


async def test_query_params(
    admin: AsyncClient,  # noqa: F811
    as_admin: Attacker,
    as_member: Attacker,
) -> None:
    await seed(admin)
    texts = [
        (as_admin, "/api/admin/users?filter=active&q="),
        (as_admin, "/api/admin/activity?entity="),
        (as_member, "/api/people?q="),
        (as_member, "/api/people?generation="),
        (as_member, "/api/people/suggestions?field="),
        (as_member, "/api/tree?root="),
        (as_member, "/api/media?kind="),
        (as_member, "/api/posts?category="),
        (as_member, "/api/people/"),
    ]
    for who, url in texts:
        for name, attack in SQL.items():
            await who.send("GET", url + quote(attack, safe=""), name)
        assert (await who.send("GET", f"{url}a%00b", "nul")).status_code == 400
        await who.send("GET", f"{url}a%ED%A0%80b", "surrogate")

    huge = 10**19  # vượt bigint của Postgres
    for who, url in [
        (as_admin, "/api/admin/users?offset="),
        (as_admin, "/api/admin/requests?offset="),
        (as_admin, "/api/admin/activity?before_id="),
        (as_member, "/api/requests/mine?offset="),
        (as_member, "/api/people?offset="),
        (as_member, "/api/people?generation="),
        (as_member, "/api/media?offset="),
        (as_member, "/api/posts?offset="),
    ]:
        for n in (huge, -huge):
            assert (await who.send("GET", f"{url}{n}", "số lớn")).status_code == 422, url
    assert as_admin.failures + as_member.failures == []


async def test_sql_text_is_stored_verbatim(admin: AsyncClient) -> None:  # noqa: F811
    """Chuỗi giống SQL là nội dung hợp lệ: lưu và trả lại nguyên văn, không bị chạy hay cắt."""
    evil = SQL["drop"]
    pid = await add(
        admin,
        "root",
        {"full_name": "Đào Văn Tổ", "gender": "male", "bio_md": evil, "address": evil},
    )
    got = (await admin.get(f"/api/people/{pid}")).json()
    assert got["bio_md"] == evil and got["address"] == evil
    # O'Brien: nháy đơn trong tên và khi tìm.
    await add(admin, "spouse_of", {"full_name": "Mary O'Brien", "gender": "female"}, pid)
    found = (await admin.get("/api/people", params={"q": "o'brien"})).json()
    assert found["total"] == 1


async def test_search_treats_like_wildcards_as_text(admin: AsyncClient) -> None:  # noqa: F811
    ids = await seed(admin)
    assert ids
    for q in ("%", "_", "a%n", "\\"):
        for url, params in (
            ("/api/admin/users", {"filter": "active", "q": q}),
            ("/api/people", {"q": q}),
        ):
            assert (await admin.get(url, params=params)).json()["total"] == 0, (url, q)
    hit = await admin.get("/api/admin/users", params={"filter": "active", "q": " ADMIN1@ "})
    assert hit.json()["total"] == 1  # tìm thường vẫn không phân biệt hoa/thường


async def test_validation_error_does_not_echo_input(client: AsyncClient) -> None:
    res = await client.post(
        "/api/auth/register",
        json={"email": "sai", "password": "mat-khau-bi-mat", "full_name": "A", "la": "bi-mat-2"},
    )
    assert res.status_code == 422
    assert "mat-khau-bi-mat" not in res.text and "bi-mat-2" not in res.text
    assert {"type", "loc", "msg"} == set(res.json()["detail"][0])


def test_unstorable_text_detection() -> None:
    assert not has_unstorable_text({"a": ["Đào Văn 👨‍👩‍👧", "dòng 1\ndòng 2\t", 1, None]})
    assert has_unstorable_text({"a": [{"b": "x\x00"}]})
    assert has_unstorable_text({"a\ud800": 1})
    deep: Any = "\x00"
    for _ in range(50_000):
        deep = [deep]
    assert has_unstorable_text(deep)
