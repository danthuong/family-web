import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select, text

from app.api.deps import DB, read_quota
from app.core.text import normalize_name
from app.models import ParentChild, Person, PersonEducation, Union
from app.schemas.person import (
    LooseBranch,
    PersonOut,
    PersonPage,
    RelativesOut,
    TreeEdge,
    TreeNode,
    TreeOut,
    TreeUnion,
)
from app.services import events, lunar, people
from app.services.media_urls import attach_avatars

# Giới hạn tốc độ đọc theo tài khoản (chống cào dữ liệu kể cả khi đã đăng nhập).
router = APIRouter(tags=["people"], dependencies=[Depends(read_quota)])

MAX_TREE_DEPTH = 6


@router.get("/people")
async def list_people(
    db: DB,
    q: Annotated[str | None, Query(max_length=100)] = None,
    generation: Annotated[int | None, Query(ge=1, le=500)] = None,
    in_clan: bool | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> PersonPage:
    stmt = people.alive(select(Person))
    order = [Person.generation.nulls_last(), Person.birth_y.nulls_last(), Person.full_name]
    if q and (norm := normalize_name(q)):
        # Mọi từ gõ vào đều phải xuất hiện trong tên (không dấu); sắp theo độ giống.
        for token in norm.split():
            stmt = stmt.where(Person.name_normalized.contains(token, autoescape=True))
        order = [
            text("word_similarity(:q, persons.name_normalized) DESC").bindparams(q=norm),
            *order,
        ]
    if generation is not None:
        stmt = stmt.where(Person.generation == generation)
    if in_clan is not None:
        stmt = stmt.where(Person.in_clan.is_(in_clan))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(stmt.order_by(*order).limit(limit).offset(offset))).scalars().all()
    items = [people.summary(p) for p in rows]
    await attach_avatars(db, items, rows)
    await people.attach_context(db, items, list(rows))
    return PersonPage(items=items, total=total)


@router.get("/people/suggestions")
async def suggestions(
    db: DB, field: Annotated[Literal["occupation", "school", "major"], Query()]
) -> list[str]:
    """Các giá trị đã nhập nhiều nhất, để gợi ý khi gõ (nghề nghiệp, trường, ngành)."""
    col = {
        "occupation": Person.occupation,
        "school": PersonEducation.school,
        "major": PersonEducation.major,
    }[field]
    stmt = select(col).where(col.is_not(None), col != "")
    if field == "occupation":
        stmt = stmt.where(Person.deleted_at.is_(None))
    rows = await db.execute(stmt.group_by(col).order_by(func.count().desc(), col).limit(40))
    return [r[0] for r in rows]


@router.get("/people/unattached")
async def unattached(db: DB) -> list[LooseBranch]:
    """ "Nhánh chờ nối": người trong họ không có cha mẹ trong cây mà không phải Thủy tổ."""
    founder = await people.founder_id(db)
    has_parent = select(ParentChild.child_id).where(ParentChild.child_id == Person.id).exists()
    stmt = people.alive(
        select(Person)
        .where(Person.in_clan.is_(True), Person.is_placeholder.is_(False), ~has_parent)
        .order_by(Person.created_at.desc())
        .limit(200)
    )
    if founder:
        stmt = stmt.where(Person.id != founder)
    persons = list((await db.execute(stmt)).scalars())
    items = [people.summary(p) for p in persons]
    await attach_avatars(db, items, persons)
    await people.attach_context(db, items, persons)
    return [
        LooseBranch(person=s, size=len(await people.descendants(db, p.id)))
        for s, p in zip(items, persons, strict=True)
    ]


@router.get("/people/{person_id}")
async def get_person(person_id: uuid.UUID, db: DB) -> PersonOut:
    person = await people.get_person(db, person_id)
    if person is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")
    out = await people.person_out(db, person)
    await attach_avatars(db, [out], [person])
    if (m := events.memorial_of(person)) is not None:
        out.next_memorial = lunar.next_memorial(m.month, m.day, events.today_vn())[0]
        out.memorial_derived = m.derived
        out.memorial_lunar = f"{m.day}/{m.month}"
    return out


@router.get("/people/{person_id}/relatives")
async def get_relatives(person_id: uuid.UUID, db: DB) -> RelativesOut:
    if await people.get_person(db, person_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")
    rel = await people.relatives(db, person_id)
    summaries = [x.person for x in rel.parents + rel.spouses + rel.children] + rel.siblings
    persons = {
        p.id: p
        for p in (
            await db.execute(select(Person).where(Person.id.in_([s.id for s in summaries])))
        ).scalars()
    }
    await attach_avatars(db, summaries, [persons[s.id] for s in summaries])
    return rel


@router.get("/tree")
async def tree(
    db: DB,
    root: uuid.UUID | None = None,
    direction: Literal["down", "up"] = "down",
    depth: Annotated[int, Query(ge=1, le=MAX_TREE_DEPTH)] = 3,
) -> TreeOut:
    """Một "cửa sổ" của cây: vài đời quanh người gốc. Không bao giờ trả cả cây."""
    root_id = root or await people.founder_id(db)
    if root_id is None:
        return TreeOut(root_id=None, persons=[], parent_child=[], unions=[])
    if await people.get_person(db, root_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")

    walk = people.descendants_window if direction == "down" else people.ancestors_window
    core_ids = await walk(db, root_id, depth)

    # Vợ/chồng của những người trong cửa sổ.
    union_rows = (
        (
            await db.execute(
                select(Union).where(
                    or_(Union.partner_a_id.in_(core_ids), Union.partner_b_id.in_(core_ids))
                )
            )
        )
        .scalars()
        .all()
    )
    ids = set(core_ids)
    for u in union_rows:
        ids.update((u.partner_a_id, u.partner_b_id))

    persons = (
        (await db.execute(people.alive(select(Person).where(Person.id.in_(ids))))).scalars().all()
    )
    alive_ids = {p.id for p in persons}

    count_rows = await db.execute(
        select(ParentChild.parent_id, func.count())
        .join(Person, Person.id == ParentChild.child_id)
        .where(ParentChild.parent_id.in_(alive_ids), Person.deleted_at.is_(None))
        .group_by(ParentChild.parent_id)
    )
    child_counts = {parent_id: n for parent_id, n in count_rows}
    edges = (
        await db.execute(
            select(ParentChild).where(
                ParentChild.parent_id.in_(alive_ids), ParentChild.child_id.in_(alive_ids)
            )
        )
    ).scalars()

    nodes = [
        TreeNode(**people.summary(p).model_dump(), child_count=child_counts.get(p.id, 0))
        for p in persons
    ]
    await attach_avatars(db, nodes, persons)
    return TreeOut(
        root_id=root_id,
        persons=nodes,
        parent_child=[
            TreeEdge(parent_id=e.parent_id, child_id=e.child_id, kind=e.kind) for e in edges
        ],
        unions=[
            TreeUnion(
                id=u.id,
                partner_a_id=u.partner_a_id,
                partner_b_id=u.partner_b_id,
                ordinal=u.ordinal,
                status=u.status,
            )
            for u in union_rows
            if u.partner_a_id in alive_ids and u.partner_b_id in alive_ids
        ],
    )
