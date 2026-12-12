"""Chống gửi trùng (Idempotency-Key, đề xuất y hệt) và phân biệt người trùng tên khi tìm kiếm."""

import uuid

from httpx import AsyncClient
from sqlalchemy import func, select

from app.db.session import SessionLocal
from app.models import ChangeRequest, Post
from tests.test_genealogy import add, admin, member  # noqa: F401 — fixtures
from tests.test_posts import POST

PERSON = {"person": {"full_name": "Nguyễn Văn Mới", "gender": "male"}, "relation": {"type": "root"}}


async def _count(model) -> int:  # type: ignore[no-untyped-def]
    async with SessionLocal() as db:
        return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def test_idempotent_submit_replays(member: AsyncClient) -> None:  # noqa: F811
    key = {"Idempotency-Key": str(uuid.uuid4())}
    body = {"kind": "person_create", "payload": PERSON, "note": None}
    first = await member.post("/api/requests", json=body, headers=key)
    assert first.status_code == 201, first.text
    again = await member.post("/api/requests", json=body, headers=key)
    assert again.status_code == 201
    assert again.headers["idempotent-replayed"] == "true"
    assert again.json()["id"] == first.json()["id"]
    assert await _count(ChangeRequest) == 1
    # Cùng khoá, nội dung khác → không xử lý
    other = {**body, "note": "khác"}
    assert (await member.post("/api/requests", json=other, headers=key)).status_code == 422
    # Khoá sai định dạng
    bad = await member.post("/api/requests", json=body, headers={"Idempotency-Key": "x"})
    assert bad.status_code == 422


async def test_failed_attempt_frees_key(member: AsyncClient) -> None:  # noqa: F811
    key = {"Idempotency-Key": str(uuid.uuid4())}
    bad = {"kind": "person_create", "payload": {"person": {"full_name": "A"}}}
    assert (await member.post("/api/requests", json=bad, headers=key)).status_code == 422
    ok = {"kind": "person_create", "payload": PERSON}
    assert (await member.post("/api/requests", json=ok, headers=key)).status_code == 201


async def test_identical_pending_request_blocked(member: AsyncClient) -> None:  # noqa: F811
    body = {"kind": "person_create", "payload": PERSON}
    assert (await member.post("/api/requests", json=body)).status_code == 201
    res = await member.post("/api/requests", json=body)
    assert res.status_code == 409
    assert "đã gửi đúng đề xuất này" in res.json()["detail"]
    assert await _count(ChangeRequest) == 1


async def test_admin_post_idempotent(admin: AsyncClient) -> None:  # noqa: F811
    key = {"Idempotency-Key": str(uuid.uuid4())}
    body = {**POST, "publish": True, "notify": False}
    a = await admin.post("/api/admin/posts", json=body, headers=key)
    b = await admin.post("/api/admin/posts", json=body, headers=key)
    assert a.status_code == b.status_code == 201
    assert a.json()["id"] == b.json()["id"]
    assert await _count(Post) == 1


async def test_namesakes_show_parents(admin: AsyncClient) -> None:  # noqa: F811
    root = await add(admin, "root", {"full_name": "Nguyễn Văn Tổ", "gender": "male"})
    wife = await add(admin, "spouse_of", {"full_name": "Trần Thị Bà", "gender": "female"}, root)
    son = await add(
        admin,
        "child_of",
        {"full_name": "Nguyễn Văn Hai", "gender": "male", "birth_y": 1900},
        root,
        other_parent_id=wife,
    )
    grandson = await add(
        admin,
        "child_of",
        {
            "full_name": "Nguyễn Văn Lâm",
            "gender": "male",
            "birth_y": 1930,
            "birth_m": 3,
            "birth_d": 12,
        },
        son,
    )
    # Người trùng tên ở nhánh khác
    res = await admin.post(
        "/api/requests",
        json={
            "kind": "person_create",
            "payload": {
                "person": {"full_name": "Nguyễn Văn Lâm", "gender": "male", "birth_y": 1960},
                "relation": {"type": "child_of", "person_id": root},
            },
        },
    )
    keys = [i["key"] for i in res.json()["detail"]["issues"] if i["severity"] == "warning"]
    res = await admin.post(
        "/api/requests",
        json={
            "kind": "person_create",
            "payload": {
                "person": {"full_name": "Nguyễn Văn Lâm", "gender": "male", "birth_y": 1960},
                "relation": {"type": "child_of", "person_id": root, "other_parent_id": wife},
            },
            "acknowledged": keys,
        },
    )
    assert res.status_code == 201, res.text

    items = (await admin.get("/api/people", params={"q": "nguyen van lam"})).json()["items"]
    assert len(items) == 2
    by_id = {i["id"]: i for i in items}
    g = by_id[grandson]
    assert g["context"] == "Con ông Nguyễn Văn Hai"
    assert (g["birth_d"], g["birth_m"], g["birth_y"]) == (12, 3, 1930)
    assert all(i["namesake_count"] == 1 for i in items)
    other = next(i for i in items if i["id"] != grandson)
    assert other["context"] == "Con ông Nguyễn Văn Tổ và bà Trần Thị Bà"
    bà = (await admin.get("/api/people", params={"q": "tran thi ba"})).json()["items"][0]
    assert bà["context"] == "Vợ ông Nguyễn Văn Tổ" and bà["namesake_count"] == 0
