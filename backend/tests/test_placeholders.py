"""Người "Chưa rõ tên", nhánh chờ nối, tự nhận hồ sơ, sửa & gửi lại đề xuất bị từ chối."""

from httpx import AsyncClient
from sqlalchemy import select

from app.db.session import SessionLocal
from app.models import User
from tests.test_genealogy import add, admin, member, submit  # noqa: F401 — fixture


async def rel(c: AsyncClient, a: str, b: str) -> dict:
    res = await c.get("/api/relationship", params={"a": a, "b": b})
    assert res.status_code == 200, res.text
    return res.json()


async def check(c: AsyncClient, kind: str, payload: dict) -> dict:
    res = await c.post("/api/requests/check", json={"kind": kind, "payload": payload})
    assert res.status_code == 200, res.text
    return res.json()


def codes(result: dict) -> set[str]:
    return {i["code"] for i in result["issues"]}


async def family(admin: AsyncClient) -> dict[str, str]:  # noqa: F811
    to = await add(admin, "root", {"full_name": "Đào Văn Tổ", "gender": "male", "birth_y": 1900})
    ong = await add(
        admin,
        "child_of",
        {"full_name": "Đào Văn Khang", "gender": "male", "birth_y": 1930, "birth_order": 2},
        to,
    )
    bac = await add(
        admin,
        "child_of",
        {"full_name": "Đào Văn Cả", "gender": "male", "birth_y": 1926, "birth_order": 1},
        to,
    )
    bac_con = await add(
        admin, "child_of", {"full_name": "Đào Văn Hưng", "gender": "male", "birth_y": 1950}, bac
    )
    bac_chau = await add(
        admin, "child_of", {"full_name": "Đào Văn Long", "gender": "male", "birth_y": 1990}, bac_con
    )
    return {"to": to, "ong": ong, "bac": bac, "bac_con": bac_con, "bac_chau": bac_chau}


async def test_grandchild_without_father_keeps_generation(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    payload = {
        "person": {"full_name": "đào minh TÀI", "gender": "male", "birth_y": 1995},
        "relation": {
            "type": "descendant_of",
            "person_id": f["ong"],
            "gap": 2,
            "placeholder_gender": "male",
        },
    }
    result = await check(admin, "person_create", payload)
    assert "placeholder_created" in codes(result)
    tai = await add(
        admin, "descendant_of", payload["person"], f["ong"], gap=2, placeholder_gender="male"
    )

    person = (await admin.get(f"/api/people/{tai}")).json()
    assert person["full_name"] == "Đào Minh Tài"  # chuẩn hoá viết hoa
    assert person["generation"] == 4  # Tổ 1 → Khang 2 → (chưa rõ) 3 → Tài 4
    parents = (await admin.get(f"/api/people/{tai}/relatives")).json()["parents"]
    assert len(parents) == 1
    gap_person = parents[0]["person"]
    assert gap_person["is_placeholder"] and gap_person["full_name"] == "Chưa rõ tên"
    assert gap_person["generation"] == 3

    # Long (đời 4, nhánh bác cả) với Tài (đời 4): anh em họ cùng đời, không bị lệch sang "chú".
    r = await rel(admin, f["bac_chau"], tai)
    assert r["a_to_b"].startswith("em trai họ"), r["a_to_b"]
    assert any("chưa rõ tên" in n for n in r["notes"])
    # Ông Khang nhìn Tài = cháu nội (qua người con chưa rõ tên, giới tính nam).
    assert (await rel(admin, f["ong"], tai))["a_to_b"] == "cháu nội"

    # Thống kê & lịch giỗ không đếm người chưa rõ tên.
    clan = (await admin.get("/api/clan")).json()
    assert clan["person_count"] == 6


async def test_unknown_gender_gap_says_both_sides(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    chau = await add(
        admin,
        "descendant_of",
        {"full_name": "Đào Thị Mai", "gender": "female", "birth_y": 1998},
        f["ong"],
        gap=2,
    )
    r = await rel(admin, chau, f["ong"])
    assert r["a_to_b"] == "ông nội/ngoại"
    assert any("nội hay bên ngoại" in n for n in r["notes"])


async def test_fill_placeholder_instead_of_duplicate(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    tai = await add(
        admin,
        "descendant_of",
        {"full_name": "Đào Minh Tài", "gender": "male", "birth_y": 1995},
        f["ong"],
        gap=2,
        placeholder_gender="male",
    )
    gap_id = (await admin.get(f"/api/people/{tai}/relatives")).json()["parents"][0]["person"]["id"]

    # Thêm con cho ông Khang → gợi ý "có thể chính là người chưa rõ tên".
    result = await check(
        admin,
        "person_create",
        {
            "person": {"full_name": "Đào Văn Bình", "gender": "male", "birth_y": 1965},
            "relation": {"type": "child_of", "person_id": f["ong"]},
        },
    )
    assert "placeholder_match" in codes(result)
    cand = next(c for c in result["candidates"] if c["placeholder"])
    assert cand["id"] == gap_id and "Đào Minh Tài" in cand["context"]

    # Thêm cha cho Tài (cùng giới tính với người chưa rõ tên) → chặn, phải điền vào người đó.
    result = await check(
        admin,
        "person_create",
        {
            "person": {"full_name": "Đào Văn Bình", "gender": "male", "birth_y": 1965},
            "relation": {"type": "parent_of", "person_id": tai},
        },
    )
    match = next(i for i in result["issues"] if i["code"] == "placeholder_match")
    assert match["severity"] == "error"

    # Điền vào: sửa người chưa rõ tên → thành hồ sơ bình thường.
    res = await submit(
        admin,
        "person_update",
        {"person_id": gap_id, "changes": {"full_name": "Đào Văn Bình", "birth_y": 1965}},
        ack_all=True,
    )
    assert res.status_code == 201, res.text
    filled = (await admin.get(f"/api/people/{gap_id}")).json()
    assert filled["full_name"] == "Đào Văn Bình" and not filled["is_placeholder"]
    assert (await rel(admin, tai, f["ong"]))["notes"] == []


async def test_second_grandchild_suggests_existing_gap(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    await add(
        admin,
        "descendant_of",
        {"full_name": "Đào Minh Tài", "gender": "male"},
        f["ong"],
        gap=2,
        placeholder_gender="male",
    )
    result = await check(
        admin,
        "person_create",
        {
            "person": {"full_name": "Đào Minh Trí", "gender": "male"},
            "relation": {
                "type": "descendant_of",
                "person_id": f["ong"],
                "gap": 2,
                "placeholder_gender": "male",
            },
        },
    )
    assert "placeholder_existing" in codes(result)
    assert any(c["placeholder"] for c in result["candidates"])


async def test_gap_year_plausibility(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    result = await check(
        admin,
        "person_create",
        {
            "person": {"full_name": "Đào Văn Sai", "gender": "male", "birth_y": 1945},
            "relation": {"type": "descendant_of", "person_id": f["ong"], "gap": 3},
        },
    )
    assert "descendant_gap_unlikely" in codes(result)


async def test_relation_validation(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    for relation in (
        {"type": "descendant_of", "person_id": f["ong"]},  # thiếu gap
        {"type": "child_of", "person_id": f["ong"], "gap": 2},  # gap sai chỗ
        {"type": "descendant_of", "person_id": f["ong"], "gap": 9},  # quá xa
        {"type": "unattached", "person_id": f["ong"]},
    ):
        res = await admin.post(
            "/api/requests/check",
            json={
                "kind": "person_create",
                "payload": {
                    "person": {"full_name": "Đào Văn A", "gender": "male"},
                    "relation": relation,
                },
            },
        )
        assert res.status_code == 422, (relation, res.text)


async def test_unattached_branch(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    loose = await add(
        admin, "unattached", {"full_name": "Đào Văn Xa", "gender": "male", "birth_y": 1940}
    )
    await add(admin, "child_of", {"full_name": "Đào Văn Gần", "gender": "male"}, loose)
    branches = (await admin.get("/api/people/unattached")).json()
    assert (await admin.get("/api/people/unattached/count")).json() == len(branches)
    assert [(b["person"]["id"], b["size"]) for b in branches] == [(loose, 2)]

    r = await rel(admin, f["ong"], loose)
    assert not r["found"] and "nhánh chưa nối" in r["notes"][0]

    # Nối nhánh: gắn Xa làm con ông Tổ → cả nhánh được đánh lại đời.
    res = await submit(
        admin,
        "relation_create",
        {"relation": {"type": "parent_child", "parent_id": f["to"], "child_id": loose}},
        ack_all=True,
    )
    assert res.status_code == 201, res.text
    assert (await admin.get("/api/people/unattached")).json() == []
    assert (await admin.get("/api/people/unattached/count")).json() == 0
    assert (await admin.get(f"/api/people/{loose}")).json()["generation"] == 2
    assert (await rel(admin, f["ong"], loose))["a_to_b"].startswith("em trai")


async def test_claim_profile(admin: AsyncClient, member: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    res = await submit(member, "account_link", {"person_id": f["bac_chau"]})
    assert res.status_code == 201, res.text
    rid = res.json()["id"]
    # Không gửi được thêm một đề xuất nhận hồ sơ khi đang chờ.
    again = await submit(member, "account_link", {"person_id": f["bac_con"]})
    assert again.status_code == 409

    res = await admin.post(f"/api/admin/requests/{rid}/approve", json={})
    assert res.status_code == 200, res.text
    async with SessionLocal() as db:
        user = (await db.execute(select(User).where(User.email == "chau@example.com"))).scalar_one()
        assert str(user.person_id) == f["bac_chau"]
    # Đã gắn rồi thì không nhận thêm.
    res = await submit(member, "account_link", {"person_id": f["bac_con"]})
    assert res.status_code == 409


async def test_claimed_profile_cannot_be_claimed_twice(admin: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    async with SessionLocal() as db:
        u = (await db.execute(select(User).where(User.email == "admin2@example.com"))).scalar_one()
        u.person_id = f["bac_chau"]  # type: ignore[assignment]
        await db.commit()
    result = await check(admin, "account_link", {"person_id": f["bac_chau"]})
    assert "already_claimed" in codes(result)


async def test_new_profile_link_me(admin: AsyncClient, member: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    res = await submit(
        member,
        "person_create",
        {
            "person": {"full_name": "Đào Văn Mới", "gender": "male", "birth_y": 2020},
            "relation": {"type": "child_of", "person_id": f["bac_chau"]},
            "link_me": True,
        },
    )
    assert res.status_code == 201, res.text
    res = await admin.post(f"/api/admin/requests/{res.json()['id']}/approve", json={})
    assert res.status_code == 200, res.text
    me = (await member.get("/api/auth/me")).json()
    assert me["person_id"] == res.json()["target_person_id"]


async def test_resubmit_after_reject(admin: AsyncClient, member: AsyncClient) -> None:  # noqa: F811
    f = await family(admin)
    payload = {
        "person": {"full_name": "Đào Văn Nhầm", "gender": "male"},
        "relation": {"type": "child_of", "person_id": f["bac_chau"]},
    }
    first = (await submit(member, "person_create", payload)).json()
    res = await admin.post(
        f"/api/admin/requests/{first['id']}/reject", json={"note": "Sai tên, là Đào Văn Nhâm"}
    )
    assert res.status_code == 200
    # Thông báo kèm nhận xét cho người gửi.
    notifs = (await member.get("/api/notifications")).json()["items"]
    assert notifs[0]["type"] == "request.rejected"
    assert notifs[0]["data"]["note"] == "Sai tên, là Đào Văn Nhâm"

    fixed = {**payload, "person": {**payload["person"], "full_name": "Đào Văn Nhâm"}}
    res = await submit(member, "person_create", fixed, resubmit_of=first["id"])
    assert res.status_code == 201, res.text
    second = res.json()
    assert second["resubmitted_from_id"] == first["id"]

    detail = (await admin.get(f"/api/requests/{second['id']}")).json()
    assert detail["previous"]["review_note"] == "Sai tên, là Đào Văn Nhâm"
    old = (await member.get(f"/api/requests/{first['id']}")).json()
    assert old["resubmitted_as_id"] == second["id"]

    # Không gửi lại lần nữa khi bản gửi lại đang chờ; không gửi lại đề xuất của người khác.
    assert (
        await submit(member, "person_create", fixed, resubmit_of=first["id"])
    ).status_code == 409
    other = await submit(admin, "person_create", fixed, resubmit_of=first["id"])
    assert other.status_code == 404


async def test_fill_placeholder_later_with_existing_person(admin: AsyncClient) -> None:  # noqa: F811
    """Tạo người chưa rõ tên trước; sau này mới biết đó là người đã có (nhập riêng) → gộp."""
    f = await family(admin)
    tai = await add(
        admin,
        "descendant_of",
        {"full_name": "Đào Minh Tài", "gender": "male", "birth_y": 1995},
        f["ong"],
        gap=2,
        placeholder_gender="male",
    )
    gap_id = (await admin.get(f"/api/people/{tai}/relatives")).json()["parents"][0]["person"]["id"]
    # Cha của Tài đã được ai đó nhập riêng ở "Nhánh chờ nối".
    binh = await add(
        admin, "unattached", {"full_name": "Đào Văn Bình", "gender": "male", "birth_y": 1965}
    )

    result = await check(
        admin,
        "person_update",
        {"person_id": gap_id, "changes": {"full_name": "Đào Văn Bình", "gender": "male"}},
    )
    assert "placeholder_is_existing" in codes(result)
    assert "gender_change" not in codes(result)  # chưa rõ → nam không phải "đổi giới tính"
    assert result["candidates"][0]["id"] == binh

    res = await submit(
        admin,
        "person_merge",
        {"keep_id": binh, "remove_id": gap_id, "reason": "Người chưa rõ tên chính là ông Bình"},
        ack_all=True,
    )
    assert res.status_code == 201, res.text
    merged = (await admin.get(f"/api/people/{binh}")).json()
    assert merged["generation"] == 3 and "Chưa rõ tên" not in merged["alt_names"]
    rel = (await admin.get(f"/api/people/{tai}/relatives")).json()
    assert [p["person"]["id"] for p in rel["parents"]] == [binh]
    assert (await admin.get("/api/people/unattached")).json() == []
    assert (await admin.get(f"/api/people/{binh}")).json()["pending_count"] == 0


async def test_add_parent_to_unattached_does_not_shift_tree(admin: AsyncClient) -> None:  # noqa: F811
    """Thêm cha cho người ở nhánh chờ nối không được làm cả cây tăng một đời."""
    f = await family(admin)
    xa = await add(admin, "unattached", {"full_name": "Đào Văn Xa", "gender": "male"})
    result = await check(
        admin,
        "person_create",
        {
            "person": {"full_name": "Đào Văn Gốc", "gender": "male"},
            "relation": {"type": "parent_of", "person_id": xa},
        },
    )
    assert "generation_shift" not in codes(result)
    goc = await add(admin, "parent_of", {"full_name": "Đào Văn Gốc", "gender": "male"}, xa)
    assert (await admin.get(f"/api/people/{f['to']}")).json()["generation"] == 1
    branches = (await admin.get("/api/people/unattached")).json()
    assert [(b["person"]["id"], b["size"]) for b in branches] == [(goc, 2)]


async def test_link_existing_as_grandchild(admin: AsyncClient) -> None:  # noqa: F811
    """Người ở nhánh chờ nối, chưa có cha trong cây: nối thẳng làm cháu của ông."""
    f = await family(admin)
    xa = await add(
        admin, "unattached", {"full_name": "Đào Văn Xa", "gender": "male", "birth_y": 1990}
    )
    con = await add(admin, "child_of", {"full_name": "Đào Văn Nhỏ", "gender": "male"}, xa)
    link = {
        "type": "parent_child",
        "parent_id": f["ong"],
        "child_id": xa,
        "gap": 2,
        "placeholder_gender": "male",
    }
    result = await check(admin, "relation_create", {"relation": link})
    assert {"placeholder_created", "subtree_attach"} <= codes(result)
    res = await submit(admin, "relation_create", {"relation": link}, ack_all=True)
    assert res.status_code == 201, res.text
    assert (await admin.get(f"/api/people/{xa}")).json()["generation"] == 4
    assert (await admin.get(f"/api/people/{con}")).json()["generation"] == 5
    parent = (await admin.get(f"/api/people/{xa}/relatives")).json()["parents"][0]["person"]
    assert parent["is_placeholder"] and parent["generation"] == 3
    assert (await admin.get("/api/people/unattached")).json() == []
    assert (await rel(admin, f["bac_chau"], xa))["a_to_b"].startswith("em trai họ")

    # Đã có cha/mẹ thì không nối làm cháu được nữa.
    again = await check(admin, "relation_create", {"relation": {**link, "parent_id": f["bac"]}})
    assert "has_parents" in codes(again)
