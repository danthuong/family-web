"""Xưng hô giữa hai người."""

from httpx import AsyncClient

from app.services.kinship import address
from tests.test_genealogy import add, admin  # noqa: F401 — fixture


async def rel(c: AsyncClient, a: str, b: str) -> dict:
    res = await c.get("/api/relationship", params={"a": a, "b": b})
    assert res.status_code == 200, res.text
    return res.json()


async def test_family_terms(admin: AsyncClient) -> None:  # noqa: F811
    m = "male"
    f = "female"

    async def kid(name: str, gender: str, parent: str, order: int, year: int, other=None) -> str:
        extra = {"other_parent_id": other} if other else {}
        return await add(
            admin,
            "child_of",
            {"full_name": name, "gender": gender, "birth_order": order, "birth_y": year},
            parent,
            **extra,
        )

    to = await add(admin, "root", {"full_name": "Cụ Tổ", "gender": m, "birth_y": 1900})
    ba = await add(admin, "spouse_of", {"full_name": "Cụ Bà", "gender": f}, to)
    bac = await kid("Ông Bác Cả", m, to, 1, 1925, ba)  # nhánh trưởng
    ong = await kid("Ông Nội", m, to, 2, 1928, ba)
    co_ba = await kid("Bà Cô", f, to, 3, 1931, ba)
    bo = await kid("Bố", m, ong, 1, 1955)
    chu = await kid("Chú Ruột", m, ong, 2, 1958)
    co = await kid("Cô Ruột", f, ong, 3, 1960)
    me = await add(admin, "spouse_of", {"full_name": "Mẹ", "gender": f}, bo)
    thim = await add(admin, "spouse_of", {"full_name": "Thím", "gender": f}, chu)
    toi = await kid("Tôi", m, bo, 2, 1985, me)
    anh = await kid("Anh Ruột", m, bo, 1, 1982, me)
    em_gai = await kid("Em Gái", f, bo, 3, 1990, me)
    con = await kid("Con Tôi", m, toi, 1, 2005)
    chau_noi = await kid("Cháu Nội", f, con, 1, 2025)
    con_chu = await kid("Con Chú", m, chu, 1, 1980)  # lớn tuổi hơn Tôi nhưng nhánh em
    bac_ho = await kid("Bác Họ", m, bac, 1, 1960)  # con ông bác cả
    con_bac_ho = await kid("Con Bác Họ", f, bac_ho, 1, 1995)  # trẻ hơn nhưng nhánh trên

    cases = [
        (toi, bo, "bố", "con trai"),
        (toi, ong, "ông nội", "cháu nội"),
        (toi, to, "cụ ông (bên nội)", "chắt"),
        (toi, anh, "anh trai", "em trai"),
        (toi, em_gai, "em gái", "anh trai"),
        (toi, chu, "chú", "cháu"),
        (toi, co, "cô", "cháu"),
        (toi, bac, "ông bác (bên nội)", "cháu"),
        (toi, co_ba, "bà cô (bên nội)", "cháu"),
        (toi, con_chu, "em trai họ", "anh trai họ"),
        (toi, con_bac_ho, "chị gái họ", "em trai họ"),
        (toi, bac_ho, "bác họ", "cháu họ"),
        (toi, con, "con trai", "bố"),
        (con, chau_noi, "con gái", "bố"),
        (toi, chau_noi, "cháu nội", "ông nội"),
        (toi, me, "mẹ", "con trai"),
        (toi, thim, "thím", None),
    ]
    for a, b, a_to_b, b_to_a in cases:
        r = await rel(admin, a, b)
        assert r["found"], (a, b)
        assert r["a_to_b"].startswith(a_to_b), (r["b"]["full_name"], r["a_to_b"], a_to_b)
        if b_to_a:
            assert r["b_to_a"].startswith(b_to_a), (r["b"]["full_name"], r["b_to_a"], b_to_a)

    r = await rel(admin, toi, chu)
    assert [p["full_name"] for p in r["path"]] == ["Tôi", "Bố", "Ông Nội", "Chú Ruột"]
    assert r["a_calls_b"] == "chú" and r["b_calls_a"] == "cháu"
    r = await rel(admin, me, bo)
    assert r["kind"] == "spouse" and r["a_to_b"] == "chồng"
    # Bên vợ/chồng: Mẹ nhìn Ông Nội = bố chồng; nhìn Chú = chú (bên chồng)
    r = await rel(admin, me, ong)
    assert r["a_to_b"] == "bố chồng", r["a_to_b"]
    r = await rel(admin, me, chu)
    assert r["kind"] == "relative_of_spouse", r
    assert (r["a_to_b"], r["b_to_a"]) == ("em chồng", "chị dâu")
    r = await rel(admin, ong, me)
    assert r["a_to_b"] == "con dâu", r["a_to_b"]
    # Không liên quan
    # Bố của thím: quá 2 lớp hôn nhân → không suy ra được xưng hô
    bo_thim = await add(admin, "parent_of", {"full_name": "Bố Thím", "gender": m}, thim)
    r = await rel(admin, me, bo_thim)
    assert r["found"] is False
    assert (await rel(admin, thim, bo_thim))["a_to_b"] == "bố"


def test_address_words() -> None:
    assert address("anh trai họ") == "anh"
    assert address("ông nội") == "ông"
    assert address("con dâu") == "con"
    assert address("cụ ông (bên nội)") == "cụ"
    assert address("chị gái") == "chị"
    assert address("bố chồng") == "bố"
