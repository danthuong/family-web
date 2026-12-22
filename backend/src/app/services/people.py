"""Truy vấn hồ sơ & quan hệ (đệ quy bằng WITH RECURSIVE)."""

import uuid
from typing import Any

from sqlalchemy import ARRAY, Uuid, bindparam, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, load_only

from app.models import (
    ChangeRequest,
    ClanSettings,
    ParentChild,
    Person,
    PersonDescription,
    PersonEducation,
    Union,
    User,
)
from app.models.enums import Gender, RequestStatus
from app.schemas.person import (
    EDITABLE_FIELDS,
    ChildOut,
    DescriptionOut,
    EducationOut,
    ParentOut,
    PersonOut,
    PersonSummary,
    RelativesOut,
    SpouseOut,
)

# Dựng alias tốn vài ms (bảng nhiều cột) → tạo sẵn một lần.
Parent = aliased(Person)
Partner = aliased(Person)

MAX_DEPTH = 300  # chặn vòng lặp vô hạn nếu dữ liệu hỏng

_DESCENDANTS = text(
    """
    WITH RECURSIVE sub(id, depth) AS (
        SELECT CAST(:root AS uuid), 0
        UNION
        SELECT pc.child_id, sub.depth + 1
        FROM parent_child pc JOIN sub ON pc.parent_id = sub.id
        WHERE sub.depth < :max_depth
    )
    SELECT id, min(depth) AS depth FROM sub GROUP BY id
    """
)

_ANCESTORS = text(
    """
    WITH RECURSIVE up(id, depth) AS (
        SELECT CAST(:root AS uuid), 0
        UNION
        SELECT pc.parent_id, up.depth + 1
        FROM parent_child pc JOIN up ON pc.child_id = up.id
        WHERE up.depth < :max_depth
    )
    SELECT id, min(depth) AS depth FROM up GROUP BY id
    """
)


_DESCENDANT_COUNTS = text(
    """
    WITH RECURSIVE sub(root, id) AS (
        SELECT r, r FROM unnest(:roots) AS r
        UNION
        SELECT sub.root, pc.child_id
        FROM parent_child pc JOIN sub ON pc.parent_id = sub.id
    )
    SELECT root, count(*) AS size FROM sub GROUP BY root
    """
).bindparams(bindparam("roots", type_=ARRAY(Uuid)))

# Chỉ tải các cột mà `summary` + `attach_avatars` + `attach_context` cần (hồ sơ có nhiều cột dài).
SUMMARY_ONLY = load_only(
    Person.full_name,
    Person.name_normalized,
    Person.nickname,
    Person.gender,
    Person.birth_y,
    Person.birth_m,
    Person.birth_d,
    Person.death_y,
    Person.is_living,
    Person.generation,
    Person.in_clan,
    Person.is_placeholder,
    Person.birth_order,
    Person.avatar_media_id,
    raiseload=True,
)


def alive(stmt):  # type: ignore[no-untyped-def]
    return stmt.where(Person.deleted_at.is_(None))


async def get_person(
    db: AsyncSession, person_id: uuid.UUID, *, lock: bool = False
) -> Person | None:
    person = await db.get(Person, person_id, with_for_update=lock)
    if person is None or person.deleted_at is not None:
        return None
    return person


async def descendants(db: AsyncSession, person_id: uuid.UUID) -> dict[uuid.UUID, int]:
    """{id: khoảng cách} của mọi hậu duệ, gồm cả chính người đó (khoảng cách 0)."""
    rows = await db.execute(_DESCENDANTS, {"root": str(person_id), "max_depth": MAX_DEPTH})
    return {r.id: r.depth for r in rows}


async def descendant_counts(db: AsyncSession, person_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    """Số người trong nhánh của từng người (tính cả chính họ), chỉ một truy vấn."""
    if not person_ids:
        return {}
    rows = await db.execute(_DESCENDANT_COUNTS, {"roots": person_ids})
    return {r.root: r.size for r in rows}


async def ancestors(db: AsyncSession, person_id: uuid.UUID) -> dict[uuid.UUID, int]:
    rows = await db.execute(_ANCESTORS, {"root": str(person_id), "max_depth": MAX_DEPTH})
    return {r.id: r.depth for r in rows}


async def descendants_window(db: AsyncSession, person_id: uuid.UUID, depth: int) -> list[uuid.UUID]:
    rows = await db.execute(_DESCENDANTS, {"root": str(person_id), "max_depth": depth})
    return [r.id for r in rows]


async def ancestors_window(db: AsyncSession, person_id: uuid.UUID, depth: int) -> list[uuid.UUID]:
    rows = await db.execute(_ANCESTORS, {"root": str(person_id), "max_depth": depth})
    return [r.id for r in rows]


async def is_ancestor(db: AsyncSession, ancestor_id: uuid.UUID, person_id: uuid.UUID) -> bool:
    return ancestor_id in await ancestors(db, person_id)


async def parents_of(db: AsyncSession, person_id: uuid.UUID) -> list[tuple[Person, ParentChild]]:
    rows = await db.execute(
        alive(
            select(Person, ParentChild)
            .join(ParentChild, ParentChild.parent_id == Person.id)
            .where(ParentChild.child_id == person_id)
        )
    )
    return [(a, b) for a, b in rows]


async def children_of(db: AsyncSession, person_id: uuid.UUID) -> list[tuple[Person, ParentChild]]:
    rows = await db.execute(
        alive(
            select(Person, ParentChild)
            .join(ParentChild, ParentChild.child_id == Person.id)
            .where(ParentChild.parent_id == person_id)
            .order_by(Person.birth_order.nulls_last(), Person.birth_y.nulls_last())
        )
    )
    return [(a, b) for a, b in rows]


async def spouses_of(db: AsyncSession, person_id: uuid.UUID) -> list[tuple[Person, Union]]:
    other = func.coalesce(
        func.nullif(Union.partner_a_id, person_id), Union.partner_b_id
    )  # người còn lại trong cặp
    rows = await db.execute(
        alive(
            select(Person, Union)
            .join(Union, Person.id == other)
            .where(or_(Union.partner_a_id == person_id, Union.partner_b_id == person_id))
            .order_by(Union.ordinal.nulls_last(), Union.start_y.nulls_last())
        )
    )
    return [(a, b) for a, b in rows]


async def founder_id(db: AsyncSession) -> uuid.UUID | None:
    """Thủy tổ: lấy từ cài đặt dòng họ; nếu chưa có thì lấy người trong họ
    ở đời cao nhất mà không có cha mẹ."""
    clan = await db.get(ClanSettings, 1)
    if clan and clan.founder_person_id:
        p = await get_person(db, clan.founder_person_id)
        if p:
            return p.id
    has_parent = select(ParentChild.child_id).where(ParentChild.child_id == Person.id).exists()
    stmt = alive(
        select(Person.id)
        .where(Person.in_clan.is_(True), ~has_parent)
        .order_by(Person.generation.nulls_last(), Person.created_at)
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


def summary(p: Person) -> PersonSummary:
    return PersonSummary(
        id=p.id,
        full_name=p.full_name,
        nickname=p.nickname,
        gender=p.gender,
        birth_y=p.birth_y,
        death_y=p.death_y,
        is_living=p.is_living,
        generation=p.generation,
        in_clan=p.in_clan,
        birth_m=p.birth_m,
        birth_d=p.birth_d,
        is_placeholder=p.is_placeholder,
        birth_order=p.birth_order,
    )


def title(gender: Gender, full_name: str) -> str:
    return {"male": "ông ", "female": "bà "}.get(gender.value, "") + full_name


async def attach_context(
    db: AsyncSession, items: list[PersonSummary], persons: list[Person]
) -> None:
    """Thêm cha mẹ (hoặc vợ/chồng với dâu/rể) và số người trùng tên — để không chọn nhầm người."""
    if not items:
        return
    ids = [p.id for p in persons]
    parents: dict[uuid.UUID, list[str]] = {}
    rows = await db.execute(
        select(ParentChild.child_id, Parent.gender, Parent.full_name)
        .join(Parent, Parent.id == ParentChild.parent_id)
        .where(ParentChild.child_id.in_(ids), Parent.deleted_at.is_(None))
        .order_by(Parent.gender)  # enum: male trước female → cha trước mẹ
    )
    for child_id, gender, name in rows.all():
        parents.setdefault(child_id, []).append(title(gender, name))
    spouses: dict[uuid.UUID, list[str]] = {}
    for col_self, col_other in (
        (Union.partner_a_id, Union.partner_b_id),
        (Union.partner_b_id, Union.partner_a_id),
    ):
        rows = await db.execute(
            select(col_self, Partner.gender, Partner.full_name)
            .join(Partner, Partner.id == col_other)
            .where(col_self.in_(ids), Partner.deleted_at.is_(None))
        )
        for self_id, gender, name in rows.all():
            spouses.setdefault(self_id, []).append(title(gender, name))
    norms = {p.name_normalized for p in persons}
    counts = dict(
        (
            await db.execute(
                select(Person.name_normalized, func.count())
                .where(
                    Person.name_normalized.in_(norms),
                    Person.deleted_at.is_(None),
                    Person.is_placeholder.is_(False),
                )
                .group_by(Person.name_normalized)
            )
        ).all()
    )
    for item, p in zip(items, persons, strict=True):
        item.namesake_count = max(counts.get(p.name_normalized, 1) - 1, 0)
        if parents.get(p.id):
            item.context = "Con " + " và ".join(parents[p.id][:2])
        elif spouses.get(p.id):
            role = {"male": "Chồng", "female": "Vợ"}.get(p.gender.value, "Vợ/chồng")
            item.context = f"{role} " + ", ".join(spouses[p.id][:2])


async def load_lists(db: AsyncSession, person_id: uuid.UUID) -> tuple[list, list]:
    edu = (
        await db.execute(
            select(PersonEducation)
            .where(PersonEducation.person_id == person_id)
            .order_by(PersonEducation.sort_order)
        )
    ).scalars()
    desc = (
        await db.execute(
            select(PersonDescription)
            .where(PersonDescription.person_id == person_id)
            .order_by(PersonDescription.sort_order)
        )
    ).scalars()
    return (
        [
            EducationOut(
                level=e.level,
                school=e.school,
                major=e.major,
                from_y=e.from_y,
                to_y=e.to_y,
                note=e.note,
            )
            for e in edu
        ],
        [DescriptionOut(label=d.label, content=d.content) for d in desc],
    )


_BOOK_FIELDS = (
    "taboo_name",
    "alt_names",
    "birth_lunar",
    "birth_approx",
    "death_m",
    "death_d",
    "death_lunar",
    "death_approx",
    "birth_place",
    "hometown",
    "burial_place",
    "occupation",
    "bio_md",
)


async def book_details(db: AsyncSession, persons: list[Person]) -> dict[uuid.UUID, dict[str, Any]]:
    """Chi tiết của nhiều hồ sơ cho cuốn gia phả in ra (hai truy vấn, dù bao nhiêu người)."""
    from app.services.events import memorial_of

    out: dict[uuid.UUID, dict[str, Any]] = {}
    for p in persons:
        m = memorial_of(p)
        out[p.id] = {f: getattr(p, f) for f in _BOOK_FIELDS} | {
            "memorial_lunar": f"{m.day}/{m.month}" if m else None,
            "education": [],
            "descriptions": [],
        }
    edu = select(PersonEducation).where(PersonEducation.person_id.in_(out))
    for e in (await db.execute(edu.order_by(PersonEducation.sort_order))).scalars():
        out[e.person_id]["education"].append(
            EducationOut(
                level=e.level,
                school=e.school,
                major=e.major,
                from_y=e.from_y,
                to_y=e.to_y,
                note=e.note,
            )
        )
    desc = select(PersonDescription).where(PersonDescription.person_id.in_(out))
    for d in (await db.execute(desc.order_by(PersonDescription.sort_order))).scalars():
        out[d.person_id]["descriptions"].append(DescriptionOut(label=d.label, content=d.content))
    return out


async def snapshot(db: AsyncSession, p: Person) -> dict[str, Any]:
    """Giá trị hiện tại của mọi trường sửa được (JSON) — dùng cho so sánh và nhật ký."""
    edu, desc = await load_lists(db, p.id)
    data: dict[str, Any] = {}
    for f in EDITABLE_FIELDS:
        if f == "education":
            data[f] = [e.model_dump(mode="json") for e in edu]
        elif f == "descriptions":
            data[f] = [d.model_dump(mode="json") for d in desc]
        else:
            v = getattr(p, f)
            data[f] = (
                str(v) if isinstance(v, uuid.UUID) else (v.value if hasattr(v, "value") else v)
            )
    return data


async def person_out(db: AsyncSession, p: Person) -> PersonOut:
    edu, desc = await load_lists(db, p.id)
    linked = (
        await db.execute(select(User.full_name).where(User.person_id == p.id))
    ).scalar_one_or_none()
    count = len(await descendants(db, p.id)) - 1
    base = summary(p).model_dump()
    extra = {
        f: getattr(p, f)
        for f in PersonOut.model_fields
        if f not in base
        and hasattr(p, f)
        and f
        not in (
            "education",
            "descriptions",
            "descendant_count",
            "linked_user_name",
            "pending_count",
        )
    }
    return PersonOut(
        **base,
        **extra,
        education=edu,
        descriptions=desc,
        descendant_count=count,
        linked_user_name=linked,
        pending_count=(
            await db.execute(
                select(func.count()).where(
                    ChangeRequest.target_person_id == p.id,
                    ChangeRequest.status == RequestStatus.PENDING,
                )
            )
        ).scalar_one(),
    )


async def relatives(db: AsyncSession, person_id: uuid.UUID) -> RelativesOut:
    parents = await parents_of(db, person_id)
    spouses = await spouses_of(db, person_id)
    children = await children_of(db, person_id)

    # Cha/mẹ còn lại của từng đứa con.
    child_ids = [c.id for c, _ in children]
    other_parent: dict[uuid.UUID, uuid.UUID] = {}
    if child_ids:
        rows = await db.execute(
            select(ParentChild.child_id, ParentChild.parent_id).where(
                ParentChild.child_id.in_(child_ids), ParentChild.parent_id != person_id
            )
        )
        other_parent = {r.child_id: r.parent_id for r in rows}

    sibling_ids: set[uuid.UUID] = set()
    parent_ids = [p.id for p, _ in parents]
    if parent_ids:
        rows = await db.execute(
            select(ParentChild.child_id).where(
                ParentChild.parent_id.in_(parent_ids), ParentChild.child_id != person_id
            )
        )
        sibling_ids = {r.child_id for r in rows}
    siblings = []
    if sibling_ids:
        siblings = (
            await db.execute(
                alive(
                    select(Person)
                    .where(Person.id.in_(sibling_ids))
                    .order_by(Person.birth_order.nulls_last(), Person.birth_y.nulls_last())
                )
            )
        ).scalars()

    return RelativesOut(
        parents=[ParentOut(person=summary(p), kind=pc.kind) for p, pc in parents],
        spouses=[
            SpouseOut(
                person=summary(p),
                union_id=u.id,
                ordinal=u.ordinal,
                status=u.status,
                start_y=u.start_y,
                end_y=u.end_y,
            )
            for p, u in spouses
        ],
        children=[
            ChildOut(person=summary(c), kind=pc.kind, other_parent_id=other_parent.get(c.id))
            for c, pc in children
        ],
        siblings=[summary(s) for s in siblings],
    )
