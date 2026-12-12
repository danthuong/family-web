"""Áp dụng một đề xuất đã được duyệt vào dữ liệu gia phả (trong transaction của người gọi)."""

import uuid
from typing import Any

from sqlalchemy import delete, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.text import normalize_name
from app.db.base import utcnow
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
from app.models.enums import RequestKind
from app.schemas.person import (
    ParentChildRel,
    PersonCreatePayload,
    PersonData,
    PersonDeletePayload,
    PersonUpdatePayload,
    RelationPayload,
    UnionRel,
)
from app.services import people
from app.services.audit import audit

LIST_FIELDS = ("education", "descriptions")


class ApplyError(Exception):
    """Dữ liệu đã thay đổi khiến đề xuất không còn áp dụng được."""


def _refresh_name(p: Person) -> None:
    p.name_normalized = normalize_name(p.full_name, p.nickname, p.taboo_name, *(p.alt_names or []))


async def _replace_lists(
    db: AsyncSession, person_id: uuid.UUID, data: PersonData, fields: set[str]
) -> None:
    if "education" in fields:
        await db.execute(delete(PersonEducation).where(PersonEducation.person_id == person_id))
        for i, e in enumerate(data.education or []):
            db.add(PersonEducation(person_id=person_id, sort_order=i, **e.model_dump()))
    if "descriptions" in fields:
        await db.execute(delete(PersonDescription).where(PersonDescription.person_id == person_id))
        for i, d in enumerate(data.descriptions or []):
            db.add(PersonDescription(person_id=person_id, sort_order=i, **d.model_dump()))


def _set_scalars(p: Person, data: PersonData, fields: set[str]) -> None:
    for f in fields - set(LIST_FIELDS):
        value = getattr(data, f)
        if f == "alt_names":
            value = value or []
        if f in ("birth_lunar", "birth_approx", "death_lunar", "death_approx") and value is None:
            value = False
        setattr(p, f, value)
    if "death_y" in fields and data.death_y and "is_living" not in fields:
        p.is_living = False


async def renumber_subtree(db: AsyncSession, root_id: uuid.UUID, generation: int) -> None:
    """Đặt lại đời thứ cho cả nhánh (người trong họ) và vợ/chồng của họ."""
    await db.execute(
        text(
            """
            WITH RECURSIVE sub(id, depth) AS (
                SELECT CAST(:root AS uuid), 0
                UNION
                SELECT pc.child_id, sub.depth + 1
                FROM parent_child pc JOIN sub ON pc.parent_id = sub.id
                WHERE sub.depth < :max_depth
            ), d AS (SELECT id, min(depth) AS depth FROM sub GROUP BY id)
            UPDATE persons p SET generation = :gen + d.depth, in_clan = true
            FROM d WHERE p.id = d.id
            """
        ),
        {"root": str(root_id), "gen": generation, "max_depth": people.MAX_DEPTH},
    )
    await _sync_spouse_generations(db, root_id)


async def _sync_spouse_generations(db: AsyncSession, root_id: uuid.UUID) -> None:
    sub = list(await people.descendants(db, root_id))
    await db.execute(
        text(
            """
            UPDATE persons s SET generation = p.generation
            FROM unions u JOIN persons p ON p.id IN (u.partner_a_id, u.partner_b_id)
            WHERE p.id = ANY(:ids) AND p.in_clan
              AND s.id IN (u.partner_a_id, u.partner_b_id) AND s.id <> p.id AND NOT s.in_clan
            """
        ),
        {"ids": sub},
    )


async def _create(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID:
    payload = PersonCreatePayload.model_validate(req.payload)
    data, rel = payload.person, payload.relation
    fields = set(data.model_fields_set)
    person = Person(full_name=data.full_name, gender=data.gender, in_clan=False)
    _set_scalars(person, data, fields)
    if data.is_living is None:
        person.is_living = data.death_y is None
    _refresh_name(person)

    anchor = await people.get_person(db, rel.person_id, lock=True) if rel.person_id else None
    if rel.type != "root" and anchor is None:
        raise ApplyError("Người liên quan không còn tồn tại.")

    if rel.type == "root":
        person.in_clan, person.generation = True, 1
        db.add(person)
        await db.flush()
        clan = await db.get(ClanSettings, 1)
        if clan is None:
            db.add(ClanSettings(id=1, name="Dòng họ", founder_person_id=person.id))
        else:
            clan.founder_person_id = person.id
    elif rel.type == "child_of":
        if anchor is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        parents = [anchor]
        if rel.other_parent_id:
            other = await people.get_person(db, rel.other_parent_id)
            if other is None:
                raise ApplyError("Cha/mẹ còn lại không còn tồn tại.")
            parents.append(other)
        clan_parent = next((x for x in parents if x.in_clan), None)
        person.in_clan = clan_parent is not None
        base = clan_parent or anchor
        person.generation = base.generation + 1 if base.generation else None
        db.add(person)
        await db.flush()
        for par in parents:
            db.add(ParentChild(parent_id=par.id, child_id=person.id, kind=rel.parent_kind))
    elif rel.type == "spouse_of":
        if anchor is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        person.generation = anchor.generation
        db.add(person)
        await db.flush()
        db.add(
            Union(
                partner_a_id=anchor.id,
                partner_b_id=person.id,
                ordinal=rel.union_ordinal,
                status=rel.union_status,
            )
        )
    else:  # parent_of
        if anchor is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        shift = anchor.in_clan and not await people.parents_of(db, anchor.id)
        if shift:
            # Thêm đời trên Thủy tổ: mọi người trong cây tăng 1 đời, người mới thành đời 1.
            await db.execute(
                update(Person)
                .where(Person.generation.is_not(None))
                .values(generation=Person.generation + 1)
            )
            person.in_clan, person.generation = True, 1
        else:
            gen = (anchor.generation or 0) - 1
            person.generation = gen if gen >= 1 else None
        db.add(person)
        await db.flush()
        db.add(ParentChild(parent_id=person.id, child_id=anchor.id, kind=rel.parent_kind))
        if shift:
            clan = await db.get(ClanSettings, 1)
            if clan is not None and clan.founder_person_id == anchor.id:
                clan.founder_person_id = person.id

    await _replace_lists(db, person.id, data, fields)
    await db.flush()
    audit(
        db,
        action="person.created",
        entity="person",
        entity_id=person.id,
        actor_id=actor_id,
        after={**await people.snapshot(db, person), "relation": rel.model_dump(mode="json")},
        request_id=req.id,
        ip=ip,
    )
    req.target_person_id = person.id
    return person.id


async def _update(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID:
    payload = PersonUpdatePayload.model_validate(req.payload)
    person = await people.get_person(db, payload.person_id, lock=True)
    if person is None:
        raise ApplyError("Hồ sơ không còn tồn tại.")
    before = await people.snapshot(db, person)
    fields = set(payload.changes.model_fields_set)
    _set_scalars(person, payload.changes, fields)
    _refresh_name(person)
    await _replace_lists(db, person.id, payload.changes, fields)
    await db.flush()
    after = await people.snapshot(db, person)
    audit(
        db,
        action="person.updated",
        entity="person",
        entity_id=person.id,
        actor_id=actor_id,
        before={f: before[f] for f in fields if f in before},
        after={f: after[f] for f in fields if f in after},
        request_id=req.id,
        ip=ip,
    )
    return person.id


async def _delete(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID:
    payload = PersonDeletePayload.model_validate(req.payload)
    person = await people.get_person(db, payload.person_id, lock=True)
    if person is None:
        raise ApplyError("Hồ sơ không còn tồn tại.")
    if await people.children_of(db, person.id):
        raise ApplyError("Người này còn con trong cây.")
    before = await people.snapshot(db, person)
    # Giữ lại quan hệ trong nhật ký để khôi phục được.
    parents = [str(p.id) for p, _ in await people.parents_of(db, person.id)]
    spouses = [str(p.id) for p, _ in await people.spouses_of(db, person.id)]
    await db.execute(delete(ParentChild).where(ParentChild.child_id == person.id))
    await db.execute(
        delete(Union).where((Union.partner_a_id == person.id) | (Union.partner_b_id == person.id))
    )
    await db.execute(update(User).where(User.person_id == person.id).values(person_id=None))
    person.deleted_at = utcnow()
    clan = await db.get(ClanSettings, 1)
    if clan and clan.founder_person_id == person.id:
        clan.founder_person_id = None
    audit(
        db,
        action="person.deleted",
        entity="person",
        entity_id=person.id,
        actor_id=actor_id,
        before={**before, "parents": parents, "spouses": spouses},
        after={"reason": payload.reason},
        request_id=req.id,
        ip=ip,
    )
    return person.id


async def _relation(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID:
    rel = RelationPayload.model_validate(req.payload).relation
    creating = req.kind == RequestKind.RELATION_CREATE
    action = "relation.created" if creating else "relation.deleted"
    data: dict[str, Any] = rel.model_dump(mode="json")

    if isinstance(rel, ParentChildRel):
        parent = await people.get_person(db, rel.parent_id, lock=True)
        child = await people.get_person(db, rel.child_id, lock=True)
        if parent is None or child is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        if creating:
            db.add(ParentChild(parent_id=parent.id, child_id=child.id, kind=rel.kind))
            await db.flush()
            if parent.in_clan and parent.generation:
                await renumber_subtree(db, child.id, parent.generation + 1)
        else:
            await db.execute(
                delete(ParentChild).where(
                    ParentChild.parent_id == parent.id, ParentChild.child_id == child.id
                )
            )
        target = child.id
    else:
        if not isinstance(rel, UnionRel):
            raise ApplyError("Quan hệ không hợp lệ.")
        a = await people.get_person(db, rel.partner_a_id, lock=True)
        b = await people.get_person(db, rel.partner_b_id, lock=True)
        if a is None or b is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        if creating:
            db.add(
                Union(
                    partner_a_id=a.id,
                    partner_b_id=b.id,
                    ordinal=rel.ordinal,
                    status=rel.status,
                    start_y=rel.start_y,
                    end_y=rel.end_y,
                )
            )
            for x, y in ((a, b), (b, a)):
                if not x.in_clan and x.generation is None and y.generation is not None:
                    x.generation = y.generation
        else:
            await db.execute(
                delete(Union).where(
                    ((Union.partner_a_id == a.id) & (Union.partner_b_id == b.id))
                    | ((Union.partner_a_id == b.id) & (Union.partner_b_id == a.id))
                )
            )
        target = a.id

    audit(
        db,
        action=action,
        entity="relation",
        entity_id=target,
        actor_id=actor_id,
        before=None if creating else data,
        after=data if creating else None,
        request_id=req.id,
        ip=ip,
    )
    return target


async def apply_request(
    db: AsyncSession, req: ChangeRequest, *, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID | None:
    if req.kind == RequestKind.PERSON_CREATE:
        return await _create(db, req, actor_id, ip)
    if req.kind == RequestKind.PERSON_UPDATE:
        return await _update(db, req, actor_id, ip)
    if req.kind == RequestKind.PERSON_DELETE:
        return await _delete(db, req, actor_id, ip)
    if req.kind in (RequestKind.RELATION_CREATE, RequestKind.RELATION_DELETE):
        return await _relation(db, req, actor_id, ip)
    raise ApplyError(f"Loại đề xuất chưa hỗ trợ: {req.kind}")
