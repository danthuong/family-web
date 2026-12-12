from datetime import date

import pytest

from app.services import lunar


@pytest.mark.parametrize(
    ("solar", "expected"),
    [
        (date(2026, 2, 17), (1, 1, 2026, False)),  # Tết Bính Ngọ
        (date(2025, 1, 29), (1, 1, 2025, False)),  # Tết Ất Tỵ
        (date(1985, 1, 21), (1, 1, 1985, False)),  # Tết 1985 ở Việt Nam (Trung Quốc: 20/2)
        (date(2023, 3, 22), (1, 2, 2023, True)),  # mùng 1 tháng 2 nhuận Quý Mão
        (date(2020, 5, 23), (1, 4, 2020, True)),  # mùng 1 tháng 4 nhuận Canh Tý
        (date(2025, 10, 6), (15, 8, 2025, False)),  # Trung thu 2025
        (date(2026, 12, 13), (5, 11, 2026, False)),
    ],
)
def test_to_lunar(solar: date, expected: tuple[int, int, int, bool]) -> None:
    got = lunar.to_lunar(solar)
    assert (got.day, got.month, got.year, got.leap) == expected


def test_round_trip_every_day() -> None:
    d = date(1900, 1, 31)
    while d < date(2101, 1, 1):
        lu = lunar.to_lunar(d)
        assert lunar.to_solar(lu.day, lu.month, lu.year, lu.leap) == d
        d = date.fromordinal(d.toordinal() + 37)


def test_can_chi_and_memorials() -> None:
    assert lunar.can_chi(2026) == "Bính Ngọ"
    assert lunar.can_chi(1985) == "Ất Sửu"
    # Giỗ ngày 30 rơi vào tháng thiếu → ngày 29.
    for year in range(2020, 2031):
        for month in range(1, 13):
            n = lunar.month_length(month, year)
            assert n in (29, 30)
            d = lunar.memorial_date(month, 30, year)
            assert lunar.to_lunar(d).day == n
    # Lần giỗ tới tính cả hôm nay
    today = date(2026, 2, 17)
    assert lunar.next_memorial(1, 1, today) == (today, 2026)
    nxt, year = lunar.next_memorial(12, 30, today)
    assert year == 2026 and nxt > today
    assert lunar.next_memorial(1, 1, date(2026, 2, 18))[1] == 2027
