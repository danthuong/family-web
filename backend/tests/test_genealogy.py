from collections.abc import AsyncIterator
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.api import deps
from app.cli import create_admin
from app.db.session import SessionLocal
from app.models import AuditLog, Notification, User
from app.models.enums import UserStatus
from tests.conftest import STRONG_PASSWORD, enable_test_totp, last_email, login, make_user
from tests.test_admin_users import new_client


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


async def submit(
    c: AsyncClient, kind: str, payload: dict[str, Any], *, ack_all: bool = False, **extra: Any
) -> Any:
    body = {"kind": kind, "payload": payload, **extra}
    res = await c.post("/api/requests", json=body)
    if res.status_code == 409 and ack_all:
        keys = [i["key"] for i in res.json()["detail"]["issues"] if i["severity"] == "warning"]
        res = await c.post("/api/requests", json={**body, "acknowledged": keys})
    return res


async def add(
    c: AsyncClient, rel_type: str, person: dict[str, Any], anchor: str | None = None, **rel: Any
) -> str:
    res = await submit(
        c,
        "person_create",
        {"person": person, "relation": {"type": rel_type, "person_id": anchor, **rel}},
        ack_all=True,
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["status"] == "approved"
    return body["target_person_id"]


async def seed(admin: AsyncClient) -> dict[str, str]:
    root = await add(
        admin, "root", {"full_name": "Nguyễn Văn Tổ", "gender": "male", "birth_y": 1850}
    )
    wife = await add(admin, "spouse_of", {"full_name": "Trần Thị Bà", "gender": "female"}, root)
    son = await add(
        admin,
        "child_of",
        {"full_name": "Nguyễn Văn Hai", "gender": "male", "birth_y": 1880, "birth_order": 1},
        root,
        other_parent_id=wife,
    )
    daughter = await add(
        admin, "child_of", {"full_name": "Nguyễn Thị Ba", "gender": "female", "birth_y": 1883}, root
    )
    return {"root": root, "wife": wife, "son": son, "daughter": daughter}


async def test_build_tree(admin: AsyncClient) -> None:
    ids = await seed(admin)
    clan = (await admin.get("/api/clan")).json()
    assert clan["founder_id"] == ids["root"] and clan["person_count"] == 4

    son = (await admin.get(f"/api/people/{ids['son']}")).json()
    assert son["generation"] == 2 and son["in_clan"] is True
    wife = (await admin.get(f"/api/people/{ids['wife']}")).json()
    assert wife["generation"] == 1 and wife["in_clan"] is False

    rel = (await admin.get(f"/api/people/{ids['son']}/relatives")).json()
    assert {p["person"]["id"] for p in rel["parents"]} == {ids["root"], ids["wife"]}
    assert [s["id"] for s in rel["siblings"]] == [ids["daughter"]]

    tree = (await admin.get("/api/tree", params={"depth": 1})).json()
    assert tree["root_id"] == ids["root"]
    nodes = {n["id"]: n for n in tree["persons"]}
    assert nodes[ids["root"]]["child_count"] == 2
    assert ids["wife"] in nodes  # vợ/chồng luôn đi kèm
    assert len(tree["unions"]) == 1


async def test_book_has_details_but_hides_the_living(admin: AsyncClient) -> None:
    ids = await seed(admin)
    dead = {
        "occupation": "Thầy đồ",
        "taboo_name": "Phúc Tổ",
        "burial_place": "Đồng Chùa",
        "is_living": False,
        "death_y": 1920,
        "death_m": 3,
        "death_d": 10,
        "death_lunar": True,
    }
    living = {"birth_m": 5, "birth_d": 6, "occupation": "Thợ mộc"}
    for key, changes in (("root", dead), ("son", living)):
        payload = {"person_id": ids[key], "changes": changes}
        res = await submit(admin, "person_update", payload, ack_all=True)
        assert res.status_code == 201, res.text
    book = (await admin.get("/api/tree/book")).json()
    people = {p["id"]: p for p in book["persons"]}
    assert set(people) == set(ids.values()) and len(book["unions"]) == 1
    root, son = people[ids["root"]], people[ids["son"]]
    assert root["taboo_name"] == "Phúc Tổ" and root["burial_place"] == "Đồng Chùa"
    assert root["memorial_lunar"] == "10/3" and root["child_count"] == 2
    # Người còn sống: chỉ tên và năm sinh.
    assert son["birth_y"] == 1880 and son["birth_m"] is None and son["occupation"] is None

    only_root = (await admin.get("/api/tree/book", params={"generations": 1})).json()
    assert {p["id"] for p in only_root["persons"]} == {ids["root"], ids["wife"]}


async def test_daughter_line_is_in_clan(admin: AsyncClient) -> None:
    ids = await seed(admin)
    husband = await add(
        admin, "spouse_of", {"full_name": "Phạm Văn Rể", "gender": "male"}, ids["daughter"]
    )
    grandchild = await add(
        admin,
        "child_of",
        {"full_name": "Phạm Văn Cháu", "gender": "male"},
        ids["daughter"],
        other_parent_id=husband,
    )
    g = (await admin.get(f"/api/people/{grandchild}")).json()
    assert g["in_clan"] is True and g["generation"] == 3  # con của con gái vẫn trong cây


async def test_member_proposal_goes_through_review(admin: AsyncClient, member: AsyncClient) -> None:
    ids = await seed(admin)
    payload = {
        "person": {
            "full_name": "Nguyễn Văn Bốn",
            "gender": "male",
            "birth_y": 1910,
            "education": [{"level": "bachelor", "school": "Đại học Bách khoa"}],
            "descriptions": [{"label": "Công tác", "content": "Kỹ sư cầu đường"}],
        },
        "relation": {"type": "child_of", "person_id": ids["son"]},
    }
    res = await submit(member, "person_create", payload)
    assert res.status_code == 201, res.text
    req = res.json()
    assert req["status"] == "pending"
    assert await last_email("admin1@example.com", "new_request")

    people = (await member.get("/api/people", params={"q": "Bon"})).json()
    assert people["total"] == 0  # chưa duyệt thì chưa vào cây

    res = await admin.post(f"/api/admin/requests/{req['id']}/approve", json={"note": "Đúng"})
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "approved"

    found = (await member.get("/api/people", params={"q": "nguyen van bon"})).json()
    assert found["total"] == 1
    person = (await member.get(f"/api/people/{found['items'][0]['id']}")).json()
    assert person["generation"] == 3
    assert person["education"][0]["school"] == "Đại học Bách khoa"
    assert person["descriptions"][0] == {"label": "Công tác", "content": "Kỹ sư cầu đường"}

    assert (await last_email("chau@example.com", "request_reviewed"))["context"]["approved"]
    notifs = (await member.get("/api/notifications")).json()
    assert notifs["items"][0]["type"] == "request.approved"

    async with SessionLocal() as db:
        log = (
            await db.execute(select(AuditLog).where(AuditLog.action == "request.approved"))
        ).scalar_one()
        admin1 = (
            await db.execute(select(User.id).where(User.email == "admin1@example.com"))
        ).scalar_one()
    assert log.actor_id == admin1  # truy vết được ai duyệt


async def test_duplicate_detection(admin: AsyncClient, member: AsyncClient) -> None:
    ids = await seed(admin)
    payload = {
        "person": {"full_name": "Nguyen Van Hai", "gender": "male", "birth_y": 1880},
        "relation": {"type": "child_of", "person_id": ids["root"]},
    }
    check = (
        await member.post("/api/requests/check", json={"kind": "person_create", "payload": payload})
    ).json()
    assert check["candidates"][0]["id"] == ids["son"]
    assert check["candidates"][0]["score"] >= 70
    assert any(i["code"] == "possible_duplicate" for i in check["issues"])

    # Có cảnh báo mà không ghi lý do → không gửi được.
    assert (await submit(member, "person_create", payload)).status_code == 409
    res = await submit(member, "person_create", payload, note="Đây là người khác, cùng tên chú")
    assert res.status_code == 201

    # Admin phải tick xác nhận cảnh báo mới duyệt được.
    rid = res.json()["id"]
    res = await admin.post(f"/api/admin/requests/{rid}/approve", json={})
    assert res.status_code == 409
    keys = [i["key"] for i in res.json()["detail"]["issues"] if i["severity"] == "warning"]
    res = await admin.post(f"/api/admin/requests/{rid}/approve", json={"acknowledged": keys})
    assert res.status_code == 200


async def test_pending_duplicate_between_members(admin: AsyncClient, member: AsyncClient) -> None:
    ids = await seed(admin)
    payload = {
        "person": {"full_name": "Nguyễn Văn Năm", "gender": "male", "birth_y": 1912},
        "relation": {"type": "child_of", "person_id": ids["son"]},
    }
    assert (await submit(member, "person_create", payload)).status_code == 201
    check = (
        await admin.post("/api/requests/check", json={"kind": "person_create", "payload": payload})
    ).json()
    assert any(i["code"] == "duplicate_pending" for i in check["issues"])


async def test_blocking_errors(admin: AsyncClient) -> None:
    ids = await seed(admin)
    res = await submit(
        admin,
        "person_create",
        {"person": {"full_name": "Ông Khác", "gender": "male"}, "relation": {"type": "root"}},
    )
    assert res.status_code == 409
    assert res.json()["detail"]["issues"][0]["code"] == "root_exists"

    # Vòng lặp: Thủy tổ làm con của cháu mình.
    res = await submit(
        admin,
        "relation_create",
        {"relation": {"type": "parent_child", "parent_id": ids["son"], "child_id": ids["root"]}},
    )
    assert {i["code"] for i in res.json()["detail"]["issues"]} >= {"cycle"}

    # Thêm cha ruột thứ hai.
    res = await submit(
        admin,
        "person_create",
        {
            "person": {"full_name": "Cha Thứ Hai", "gender": "male"},
            "relation": {"type": "parent_of", "person_id": ids["son"]},
        },
    )
    assert any(i["code"] == "too_many_parents" for i in res.json()["detail"]["issues"])

    # Xoá người còn con.
    res = await submit(admin, "person_delete", {"person_id": ids["root"], "reason": "thử xoá"})
    assert any(i["code"] == "has_children" for i in res.json()["detail"]["issues"])


async def test_concurrent_edit_is_flagged(admin: AsyncClient, member: AsyncClient) -> None:
    ids = await seed(admin)
    res = await submit(
        member, "person_update", {"person_id": ids["son"], "changes": {"birth_y": 1881}}
    )
    rid = res.json()["id"]
    # Trong lúc chờ, admin sửa trực tiếp cùng trường.
    res = await submit(
        admin,
        "person_update",
        {"person_id": ids["son"], "changes": {"birth_y": 1879}},
        ack_all=True,
    )
    assert res.status_code == 201

    detail = (await admin.get(f"/api/admin/requests/{rid}")).json()
    row = detail["diff"][0]
    assert row == {
        "field": "birth_y",
        "base": 1880,
        "current": 1879,
        "proposed": 1881,
        "changed_since": True,
    }
    res = await admin.post(f"/api/admin/requests/{rid}/approve", json={})
    assert res.status_code == 409
    assert any(i["code"] == "stale_field" for i in res.json()["detail"]["issues"])


async def test_update_and_delete(admin: AsyncClient) -> None:
    ids = await seed(admin)
    res = await submit(
        admin,
        "person_update",
        {
            "person_id": ids["daughter"],
            "changes": {"death_y": 1950, "descriptions": [{"content": "Hiền lành"}]},
        },
        ack_all=True,
    )
    assert res.status_code == 201
    p = (await admin.get(f"/api/people/{ids['daughter']}")).json()
    assert p["death_y"] == 1950 and p["is_living"] is False
    assert p["descriptions"] == [{"label": None, "content": "Hiền lành"}]
    assert p["full_name"] == "Nguyễn Thị Ba"  # trường không gửi thì giữ nguyên

    res = await submit(
        admin, "person_delete", {"person_id": ids["daughter"], "reason": "Nhập nhầm"}
    )
    assert res.status_code == 201
    assert (await admin.get(f"/api/people/{ids['daughter']}")).status_code == 404


async def test_add_generation_above_founder(admin: AsyncClient) -> None:
    ids = await seed(admin)
    elder = await add(
        admin, "parent_of", {"full_name": "Nguyễn Văn Cụ", "gender": "male"}, ids["root"]
    )
    assert (await admin.get(f"/api/people/{elder}")).json()["generation"] == 1
    assert (await admin.get(f"/api/people/{ids['son']}")).json()["generation"] == 3
    assert (await admin.get("/api/clan")).json()["founder_id"] == elder


async def test_attach_existing_branch_renumbers(admin: AsyncClient) -> None:
    ids = await seed(admin)
    # Một nhánh được nhập riêng lẻ (chưa nối vào cây): tạo bằng cách thêm cha cho người ngoài họ.
    loose = await add(
        admin, "spouse_of", {"full_name": "Lê Văn Lạc", "gender": "male"}, ids["daughter"]
    )
    kid = await add(admin, "child_of", {"full_name": "Lê Văn Con", "gender": "male"}, loose)
    # Gỡ quan hệ hôn nhân rồi gắn Lạc làm con của Hai → cả nhánh được đánh lại đời.
    res = await submit(
        admin,
        "relation_create",
        {"relation": {"type": "parent_child", "parent_id": ids["son"], "child_id": loose}},
        ack_all=True,
    )
    assert res.status_code == 201, res.text
    assert (await admin.get(f"/api/people/{loose}")).json()["generation"] == 3
    k = (await admin.get(f"/api/people/{kid}")).json()
    assert k["generation"] == 4 and k["in_clan"] is True


async def test_withdraw(admin: AsyncClient, member: AsyncClient) -> None:
    ids = await seed(admin)
    res = await submit(
        member, "person_update", {"person_id": ids["son"], "changes": {"nickname": "Cả"}}
    )
    rid = res.json()["id"]
    assert (await member.post(f"/api/requests/{rid}/withdraw")).json()["status"] == "withdrawn"
    mine = (await member.get("/api/requests/mine")).json()
    assert mine["items"][0]["status"] == "withdrawn"


async def test_read_quota_blocks_scraping(
    admin: AsyncClient, member: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await seed(admin)
    monkeypatch.setattr(deps, "READ_LIMIT", 3)
    codes = [(await member.get("/api/people")).status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200] and codes[3] == 429
    async with SessionLocal() as db:
        types = (await db.execute(select(Notification.type))).scalars().all()
    assert "security.read_rate_exceeded" in types

    for _ in range(6):
        await member.get("/api/people")
    async with SessionLocal() as db:
        status = (
            await db.execute(select(User.status).where(User.email == "chau@example.com"))
        ).scalar_one()
    assert status == UserStatus.SUSPENDED
    assert await last_email("admin1@example.com", "security_alert")
