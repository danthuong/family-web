"""Chuẩn hoá dữ liệu đã có (nhập trước khi có quy tắc chuẩn hoá): xem trước rồi mới áp dụng."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.normalize import clean_line, normalize_name, normalize_phone, normalize_place
from app.core.text import normalize_name as search_key
from app.models import ClanSettings, Person, PersonEducation, User


def _cap_first(v: str) -> str:
    v = clean_line(v)
    return v[:1].upper() + v[1:]


PERSON_RULES: dict[str, Callable[[str], str]] = {
    "full_name": normalize_name,
    "taboo_name": normalize_name,
    "nickname": _cap_first,
    "birth_place": normalize_place,
    "hometown": normalize_place,
    "residence": normalize_place,
    "burial_place": normalize_place,
    "occupation": clean_line,
    "phone": normalize_phone,
    "email": lambda v: clean_line(v).lower(),
    "address": clean_line,
}
EDU_RULES: dict[str, Callable[[str], str]] = {"school": _cap_first, "major": clean_line}
CLAN_RULES: dict[str, Callable[[str], str]] = {
    "ancestral_hall_address": normalize_place,
    "origin_place": normalize_place,
    "contact_name": normalize_name,
    "contact_phone": normalize_phone,
}


@dataclass
class Change:
    entity: str  # "Người", "Học vấn", "Dòng họ", "Tài khoản"
    label: str  # tên để người xem nhận ra
    field: str
    old: Any
    new: Any = None
    error: str | None = None  # không tự chuẩn hoá được → cần sửa tay
    obj: Any = None


def _check(
    entity: str, label: str, obj: Any, rules: dict[str, Callable[[str], str]]
) -> list[Change]:
    out = []
    for field, fn in rules.items():
        old = getattr(obj, field)
        if not old:
            continue
        try:
            new = fn(old)
        except ValueError as e:
            out.append(Change(entity, label, field, old, error=str(e), obj=obj))
            continue
        if new != old:
            out.append(Change(entity, label, field, old, new, obj=obj))
    return out


async def plan(db: AsyncSession) -> list[Change]:
    changes: list[Change] = []
    persons = (await db.execute(select(Person).where(Person.deleted_at.is_(None)))).scalars().all()
    for p in persons:
        changes += _check("Người", p.full_name, p, PERSON_RULES)
        if p.alt_names:
            try:
                new_alt = [normalize_name(n) for n in p.alt_names]
                if new_alt != p.alt_names:
                    changes.append(
                        Change("Người", p.full_name, "alt_names", p.alt_names, new_alt, obj=p)
                    )
            except ValueError as e:
                changes.append(
                    Change("Người", p.full_name, "alt_names", p.alt_names, error=str(e), obj=p)
                )
    rows = await db.execute(select(PersonEducation, Person.full_name).join(Person))
    for edu, name in rows:
        changes += _check("Học vấn", name, edu, EDU_RULES)
    clan = await db.get(ClanSettings, 1)
    if clan:
        changes += _check("Dòng họ", clan.name, clan, CLAN_RULES)
    for u in (await db.execute(select(User))).scalars():
        changes += _check("Tài khoản", u.email, u, {"full_name": normalize_name})
    return changes


def apply(changes: list[Change]) -> int:
    n = 0
    for c in changes:
        if c.error is None:
            setattr(c.obj, c.field, c.new)
            n += 1
    for p in {id(c.obj): c.obj for c in changes if isinstance(c.obj, Person)}.values():
        p.name_normalized = search_key(p.full_name, p.nickname, p.taboo_name, *(p.alt_names or []))
    return n
