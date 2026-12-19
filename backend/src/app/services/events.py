"""Lịch giỗ: ngày giỗ âm lịch của người đã mất → ngày dương lịch sắp tới."""

from dataclasses import dataclass
from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Person
from app.services import lunar

VN = ZoneInfo("Asia/Ho_Chi_Minh")


def today_vn() -> date:
    return datetime.now(VN).date()


@dataclass
class Memorial:
    month: int
    day: int
    derived: bool  # suy ra từ ngày mất (không ghi riêng)
    death_lunar_year: int | None


def memorial_of(p: Person) -> Memorial | None:
    """Ngày giỗ âm lịch: ưu tiên trường ghi riêng, nếu không thì lấy từ ngày mất."""
    death_ly: int | None = None
    if p.death_y and p.death_m and p.death_d:
        if p.death_lunar:
            death_ly = p.death_y
        else:
            try:
                death_ly = lunar.to_lunar(date(p.death_y, p.death_m, p.death_d)).year
            except ValueError:
                death_ly = None
    elif p.death_y:
        death_ly = p.death_y  # chỉ biết năm: coi gần đúng
    if p.memorial_lunar_m and p.memorial_lunar_d:
        return Memorial(p.memorial_lunar_m, p.memorial_lunar_d, False, death_ly)
    if p.is_living or not (p.death_m and p.death_d):
        return None
    if p.death_lunar:
        return Memorial(p.death_m, p.death_d, True, death_ly)
    if not p.death_y:
        return None  # ngày mất dương lịch mà không có năm → không đổi được
    try:
        lu = lunar.to_lunar(date(p.death_y, p.death_m, p.death_d))
    except ValueError:
        return None
    return Memorial(lu.month, lu.day, True, death_ly)


@dataclass
class Upcoming:
    person: Person
    memorial: Memorial
    date: date
    lunar_year: int
    days_until: int

    @property
    def anniversary(self) -> int | None:
        """Giỗ lần thứ mấy (giỗ đầu = 1)."""
        if self.memorial.death_lunar_year is None:
            return None
        n = self.lunar_year - self.memorial.death_lunar_year
        return n if n >= 1 else None


def has_memorial_clause():  # type: ignore[no-untyped-def]
    return or_(
        and_(Person.memorial_lunar_m.is_not(None), Person.memorial_lunar_d.is_not(None)),
        and_(
            Person.is_living.is_(False),
            Person.death_m.is_not(None),
            Person.death_d.is_not(None),
        ),
    )


async def upcoming(db: AsyncSession, *, days: int, today: date | None = None) -> list[Upcoming]:
    today = today or today_vn()
    rows = (
        await db.execute(
            select(Person).where(
                Person.deleted_at.is_(None),
                Person.is_placeholder.is_(False),
                has_memorial_clause(),
            )
        )
    ).scalars()
    out: list[Upcoming] = []
    for p in rows:
        m = memorial_of(p)
        if m is None:
            continue
        try:
            d, ly = lunar.next_memorial(m.month, m.day, today)
        except ValueError:
            continue
        delta = (d - today).days
        if delta <= days:
            out.append(Upcoming(p, m, d, ly, delta))
    out.sort(key=lambda u: (u.date, u.person.generation or 999, u.person.full_name))
    return out
