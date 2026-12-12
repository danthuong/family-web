"""Lịch giỗ."""

from datetime import date

from httpx import AsyncClient

from app.services import events, lunar
from tests.test_genealogy import add, admin  # noqa: F401 — fixture


async def test_memorials(admin: AsyncClient) -> None:  # noqa: F811
    today = events.today_vn()
    lu = lunar.to_lunar(today)
    # Giỗ ghi riêng: đúng ngày âm hôm nay → hôm nay là ngày giỗ
    a = await add(
        admin,
        "root",
        {
            "full_name": "Nguyễn Văn Cụ",
            "gender": "male",
            "is_living": False,
            "death_y": 1950,
            "memorial_lunar_m": lu.month,
            "memorial_lunar_d": lu.day,
        },
    )
    # Ngày mất dương lịch → tự suy ra ngày giỗ âm lịch
    b = await add(
        admin,
        "spouse_of",
        {
            "full_name": "Trần Thị Cụ",
            "gender": "female",
            "is_living": False,
            "death_y": 1985,
            "death_m": 1,
            "death_d": 21,  # = mùng 1 Tết Ất Sửu
        },
        a,
    )
    # Người còn sống, không có ngày giỗ → không xuất hiện
    await add(admin, "child_of", {"full_name": "Nguyễn Văn Sống", "gender": "male"}, a)

    res = (await admin.get("/api/events/memorials", params={"days": 400})).json()
    assert res["total"] == 2
    first = res["items"][0]
    assert first["person"]["id"] == a and first["days_until"] == 0
    assert first["derived"] is False and first["date"] == today.isoformat()
    assert first["anniversary"] == lu.year - 1950
    second = next(i for i in res["items"] if i["person"]["id"] == b)
    assert (second["lunar_day"], second["lunar_month"], second["derived"]) == (1, 1, True)
    assert lunar.to_lunar(date.fromisoformat(second["date"])).day == 1

    person = (await admin.get(f"/api/people/{b}")).json()
    assert person["memorial_lunar"] == "1/1" and person["memorial_derived"] is True
    assert person["next_memorial"] == second["date"]

    today_res = (await admin.get("/api/calendar/today")).json()
    assert today_res["lunar_day"] == lu.day and today_res["year_name"] == lu.year_name

    # Lọc theo số ngày
    near = (await admin.get("/api/events/memorials", params={"days": 0})).json()
    assert [i["person"]["id"] for i in near["items"]] == [a]
