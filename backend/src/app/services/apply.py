"""Áp dụng một đề xuất đã được duyệt vào dữ liệu gia phả (trong transaction của người gọi)."""

import uuid
from typing import Any

from sqlalchemy import delete, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.text import normalize_name
from app.db.base import utcnow
from app.models import (
    ChangeRequest,
    ClanSettings,
    MediaPerson,
    ParentChild,
    Person,
    PersonDescription,
    PersonEducation,
    Union,
    User,
)
from app.models.enums import ParentKind, RequestKind, UnionStatus
from app.schemas.media import MediaUploadPayload
from app.schemas.person import (
    EDITABLE_FIELDS,
    PLACEHOLDER_NAME,
    AccountLinkPayload,
    ParentChildRel,
    PersonCreatePayload,
    PersonData,
    PersonDeletePayload,
    PersonMergePayload,
    PersonUpdatePayload,
    RelationPayload,
    UnionRel,
)
from app.schemas.post import PostCreatePayload
from app.services import media as media_svc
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
    if rel.type not in ("root", "unattached") and anchor is None:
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
    elif rel.type == "descendant_of":
        if anchor is None or rel.gap is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        parent = await _placeholder_chain(
            db, anchor, rel.gap - 1, rel.placeholder_gender, person.is_living, req, actor_id, ip
        )
        person.in_clan = anchor.in_clan
        person.generation = anchor.generation + rel.gap if anchor.generation else None
        db.add(person)
        await db.flush()
        db.add(ParentChild(parent_id=parent.id, child_id=person.id, kind=rel.parent_kind))
    elif rel.type == "unattached":
        # Chưa biết nối vào đâu: nằm trong "Nhánh chờ nối" cho tới khi admin nối vào cây.
        person.in_clan, person.generation = True, None
        db.add(person)
        await db.flush()
    else:  # parent_of
        if anchor is None:
            raise ApplyError("Người liên quan không còn tồn tại.")
        no_parents = not await people.parents_of(db, anchor.id)
        shift = anchor.in_clan and no_parents and anchor.id == await people.founder_id(db)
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
            if anchor.in_clan and no_parents:
                # Đầu nhánh chờ nối: cha/mẹ thêm vào cũng là người trong họ, thành đầu nhánh.
                person.in_clan = True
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
    if payload.link_me:
        await _link_account(db, req, person, actor_id, ip)
    return person.id


async def _placeholder_chain(
    db: AsyncSession,
    anchor: Person,
    steps: int,
    gender: Any,
    is_living: bool,
    req: ChangeRequest,
    actor_id: uuid.UUID,
    ip: str | None,
) -> Person:
    """Biết ông mà chưa biết cha: tạo `steps` đời ở giữa là người "Chưa rõ tên" để số đời,
    vai vế và xưng hô vẫn đúng. Ai biết thì điền thông tin vào sau. Trả về đời cuối cùng."""
    parent = anchor
    for step in range(1, steps + 1):
        ph = Person(
            full_name=PLACEHOLDER_NAME,
            gender=gender,
            in_clan=anchor.in_clan,
            generation=anchor.generation + step if anchor.generation else None,
            is_placeholder=True,
            is_living=is_living,
        )
        _refresh_name(ph)
        db.add(ph)
        await db.flush()
        db.add(ParentChild(parent_id=parent.id, child_id=ph.id, kind=ParentKind.BIOLOGICAL))
        audit(
            db,
            action="person.created",
            entity="person",
            entity_id=ph.id,
            actor_id=actor_id,
            after={"placeholder": True, "child_of": str(parent.id)},
            request_id=req.id,
            ip=ip,
        )
        parent = ph
    return parent


async def _link_account(
    db: AsyncSession, req: ChangeRequest, person: Person, actor_id: uuid.UUID, ip: str | None
) -> None:
    user = await db.get(User, req.submitted_by, with_for_update=True)
    if user is None:
        raise ApplyError("Tài khoản người gửi không còn tồn tại.")
    if user.person_id is not None and user.person_id != person.id:
        raise ApplyError(f"Tài khoản {user.full_name} đã gắn với một hồ sơ khác.")
    other = (
        await db.execute(select(User.id).where(User.person_id == person.id, User.id != user.id))
    ).first()
    if other is not None:
        raise ApplyError(f"Hồ sơ {person.full_name} đã gắn với tài khoản khác.")
    user.person_id = person.id
    audit(
        db,
        action="user.person_linked",
        entity="user",
        entity_id=user.id,
        actor_id=actor_id,
        before={"person_id": None},
        after={"person_id": str(person.id)},
        request_id=req.id,
        ip=ip,
    )


async def _account_link(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID:
    payload = AccountLinkPayload.model_validate(req.payload)
    person = await people.get_person(db, payload.person_id)
    if person is None:
        raise ApplyError("Hồ sơ không còn tồn tại.")
    if person.is_placeholder:
        raise ApplyError("Hồ sơ này chưa có tên. Hãy bổ sung thông tin trước.")
    await _link_account(db, req, person, actor_id, ip)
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
    if "avatar_media_id" in fields and payload.changes.avatar_media_id:
        found = await media_svc.load_many(db, [payload.changes.avatar_media_id])
        if media_svc.usable_issues(found, [payload.changes.avatar_media_id]):
            raise ApplyError("Ảnh đại diện không còn dùng được.")
        media_svc.approve(found.values())
    _set_scalars(person, payload.changes, fields)
    if person.is_placeholder and person.full_name != PLACEHOLDER_NAME:
        person.is_placeholder = False  # đã biết tên: thành hồ sơ bình thường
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
    relations = await relations_record(db, person.id)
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
        before={**before, "relations": relations},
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
            direct = parent
            if rel.gap > 1:
                direct = await _placeholder_chain(
                    db,
                    parent,
                    rel.gap - 1,
                    rel.placeholder_gender,
                    child.is_living,
                    req,
                    actor_id,
                    ip,
                )
            db.add(ParentChild(parent_id=direct.id, child_id=child.id, kind=rel.kind))
            await db.flush()
            if parent.in_clan and parent.generation:
                await renumber_subtree(db, child.id, parent.generation + rel.gap)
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


async def relations_record(db: AsyncSession, person_id: uuid.UUID) -> dict[str, list]:
    """Mọi quan hệ của một người dưới dạng JSON — lưu vào nhật ký để khôi phục."""
    return {
        "parents": [
            {"id": str(p.id), "kind": pc.kind.value}
            for p, pc in await people.parents_of(db, person_id)
        ],
        "children": [
            {"id": str(c.id), "kind": pc.kind.value}
            for c, pc in await people.children_of(db, person_id)
        ],
        "unions": [
            {
                "id": str(sp.id),
                "ordinal": u.ordinal,
                "status": u.status.value,
                "start_y": u.start_y,
                "end_y": u.end_y,
            }
            for sp, u in await people.spouses_of(db, person_id)
        ],
    }


async def _union_exists(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> bool:
    row = await db.execute(
        select(Union.id).where(
            or_(
                (Union.partner_a_id == a) & (Union.partner_b_id == b),
                (Union.partner_a_id == b) & (Union.partner_b_id == a),
            )
        )
    )
    return row.first() is not None


async def _edge_exists(db: AsyncSession, parent: uuid.UUID, child: uuid.UUID) -> bool:
    row = await db.execute(
        select(ParentChild.parent_id).where(
            ParentChild.parent_id == parent, ParentChild.child_id == child
        )
    )
    return row.first() is not None


async def restore_relations(
    db: AsyncSession, person_id: uuid.UUID, rec: dict[str, list]
) -> list[dict[str, str]]:
    """Tạo lại các quan hệ đã lưu (bỏ qua người không còn tồn tại / quan hệ đã có)."""
    alive_ids = {
        r.id
        for r in await db.execute(
            people.alive(select(Person.id)).where(
                Person.id.in_(
                    [
                        uuid.UUID(x["id"])
                        for k in ("parents", "children", "unions")
                        for x in rec.get(k, [])
                    ]
                )
            )
        )
    }
    created: list[dict[str, str]] = []
    for link in rec.get("parents", []):
        pid = uuid.UUID(link["id"])
        if pid in alive_ids and not await _edge_exists(db, pid, person_id):
            db.add(ParentChild(parent_id=pid, child_id=person_id, kind=ParentKind(link["kind"])))
            created.append(
                {"type": "parent_child", "parent_id": str(pid), "child_id": str(person_id)}
            )
    for link in rec.get("children", []):
        cid = uuid.UUID(link["id"])
        if cid in alive_ids and not await _edge_exists(db, person_id, cid):
            db.add(ParentChild(parent_id=person_id, child_id=cid, kind=ParentKind(link["kind"])))
            created.append(
                {"type": "parent_child", "parent_id": str(person_id), "child_id": str(cid)}
            )
    for u in rec.get("unions", []):
        sid = uuid.UUID(u["id"])
        if sid in alive_ids and sid != person_id and not await _union_exists(db, person_id, sid):
            db.add(
                Union(
                    partner_a_id=person_id,
                    partner_b_id=sid,
                    ordinal=u.get("ordinal"),
                    status=UnionStatus(u.get("status") or "married"),
                    start_y=u.get("start_y"),
                    end_y=u.get("end_y"),
                )
            )
            created.append(
                {"type": "union", "partner_a_id": str(person_id), "partner_b_id": str(sid)}
            )
    await db.flush()
    return created


async def regenerate(db: AsyncSession, person: Person) -> None:
    """Tính lại đời thứ cho một người (theo cha/mẹ trong họ) và cả nhánh dưới."""
    if not person.in_clan:
        return
    gens = [
        p.generation
        for p, _ in await people.parents_of(db, person.id)
        if p.in_clan and p.generation
    ]
    if gens:
        await renumber_subtree(db, person.id, min(gens) + 1)
    elif await people.founder_id(db) == person.id:
        await renumber_subtree(db, person.id, 1)


MERGE_SCALARS = tuple(
    f for f in EDITABLE_FIELDS if f not in (*LIST_FIELDS, "alt_names", "full_name")
)


async def undo_merge_fill(
    db: AsyncSession, keep: Person, before: dict[str, Any], after: dict[str, Any]
) -> list[str]:
    """Khi khôi phục hồ sơ bị gộp: bỏ những gì đã chép sang hồ sơ giữ lại.

    Chỉ hoàn tác trường nào từ lúc gộp tới giờ chưa bị ai sửa.
    """
    keep_before = before.get("keep") or {}
    if not keep_before:
        return []
    cur = await people.snapshot(db, keep)
    reverted: list[str] = []
    for f in after.get("filled", []):
        if f in cur and cur[f] == before.get(f):
            setattr(keep, f, keep_before.get(f))
            reverted.append(f)

    old_names = set(keep_before.get("alt_names") or [])
    came = {before.get("full_name"), *(before.get("alt_names") or [])} - old_names
    names = [n for n in (cur.get("alt_names") or []) if n not in came]
    if names != (cur.get("alt_names") or []):
        keep.alt_names = names
        reverted.append("alt_names")

    def edu_key(e: dict[str, Any]) -> tuple[Any, ...]:
        return (e.get("level"), e.get("school"), e.get("major"), e.get("from_y"))

    def desc_key(d: dict[str, Any]) -> tuple[Any, ...]:
        return (d.get("label"), d.get("content"))

    for field, key in (("education", edu_key), ("descriptions", desc_key)):
        old = {key(x) for x in keep_before.get(field) or []}
        added = {key(x) for x in before.get(field) or []} - old
        kept = [x for x in cur.get(field) or [] if key(x) not in added]
        if len(kept) != len(cur.get(field) or []):
            await _replace_lists(db, keep.id, PersonData.model_validate({field: kept}), {field})
            reverted.append(field)
    _refresh_name(keep)
    return reverted


async def _merge(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID:
    payload = PersonMergePayload.model_validate(req.payload)
    keep = await people.get_person(db, payload.keep_id, lock=True)
    remove = await people.get_person(db, payload.remove_id, lock=True)
    if keep is None or remove is None or keep.id == remove.id:
        raise ApplyError("Hồ sơ không còn tồn tại.")
    keep_before = await people.snapshot(db, keep)
    remove_before = await people.snapshot(db, remove)
    rec = await relations_record(db, remove.id)

    # 1) Chuyển quan hệ của hồ sơ bị gộp sang hồ sơ giữ lại.
    await db.execute(
        delete(ParentChild).where(
            or_(ParentChild.parent_id == remove.id, ParentChild.child_id == remove.id)
        )
    )
    await db.execute(
        delete(Union).where(or_(Union.partner_a_id == remove.id, Union.partner_b_id == remove.id))
    )
    await db.flush()
    rec_for_keep = {k: [x for x in v if x["id"] != str(keep.id)] for k, v in rec.items()}
    moved = await restore_relations(db, keep.id, rec_for_keep)

    # 2) Điền các trường còn trống từ hồ sơ bị gộp; nối danh sách.
    filled = []
    for f in MERGE_SCALARS:
        if getattr(keep, f) in (None, "") and getattr(remove, f) not in (None, "", False):
            setattr(keep, f, getattr(remove, f))
            filled.append(f)
    names = list(keep.alt_names or [])
    for n in [] if remove.is_placeholder else [remove.full_name, *(remove.alt_names or [])]:
        if n and n != keep.full_name and n not in names:
            names.append(n)
    keep.alt_names = names
    k_edu, k_desc = await people.load_lists(db, keep.id)
    r_edu, r_desc = await people.load_lists(db, remove.id)
    edu_keys = {(e.level, e.school, e.major, e.from_y) for e in k_edu}
    for i, e in enumerate(r_edu):
        if (e.level, e.school, e.major, e.from_y) not in edu_keys:
            db.add(
                PersonEducation(
                    person_id=keep.id,
                    level=e.level,
                    school=e.school,
                    major=e.major,
                    from_y=e.from_y,
                    to_y=e.to_y,
                    note=e.note,
                    sort_order=len(k_edu) + i,
                )
            )
    desc_keys = {(d.label, d.content) for d in k_desc}
    for i, d in enumerate(r_desc):
        if (d.label, d.content) not in desc_keys:
            db.add(
                PersonDescription(
                    person_id=keep.id,
                    label=d.label,
                    content=d.content,
                    sort_order=len(k_desc) + i,
                )
            )
    if remove.in_clan and not keep.in_clan:
        keep.in_clan = True
    if keep.avatar_media_id is None and remove.avatar_media_id is not None:
        keep.avatar_media_id = remove.avatar_media_id
    _refresh_name(keep)

    # 3) Ảnh được gắn tên, tài khoản liên kết, Thủy tổ.
    await db.execute(
        text(
            "INSERT INTO media_people (media_id, person_id) "
            "SELECT media_id, :keep FROM media_people WHERE person_id = :remove "
            "ON CONFLICT DO NOTHING"
        ),
        {"keep": keep.id, "remove": remove.id},
    )
    await db.execute(delete(MediaPerson).where(MediaPerson.person_id == remove.id))
    keep_has_user = (await db.execute(select(User.id).where(User.person_id == keep.id))).first()
    await db.execute(
        update(User)
        .where(User.person_id == remove.id)
        .values(person_id=None if keep_has_user else keep.id)
    )
    clan = await db.get(ClanSettings, 1)
    if clan and clan.founder_person_id == remove.id:
        clan.founder_person_id = keep.id

    remove.deleted_at = utcnow()
    remove.merged_into_id = keep.id
    await db.flush()
    await regenerate(db, keep)
    await _sync_spouse_generations(db, keep.id)

    audit(
        db,
        action="person.merged",
        entity="person",
        entity_id=remove.id,
        actor_id=actor_id,
        before={**remove_before, "relations": rec, "keep": keep_before},
        after={"keep_id": str(keep.id), "moved": moved, "filled": filled, "reason": payload.reason},
        request_id=req.id,
        ip=ip,
    )
    return keep.id


async def _post_create(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> None:
    from app.models import Post, User
    from app.services import posts

    data = PostCreatePayload.model_validate(req.payload)
    post = Post(
        author_id=req.submitted_by,
        approved_by=actor_id,
        **data.model_dump(exclude={"media_ids"}),
    )
    db.add(post)
    await db.flush()
    await _attach_post_media(db, post.id, data.cover_media_id, data.media_ids)
    actor = await db.get(User, actor_id)
    if actor is None:
        raise ApplyError("Không tìm thấy người duyệt.")
    await posts.publish(db, post, actor=actor, notify=True)
    audit(
        db,
        action="post.published",
        entity="post",
        entity_id=post.id,
        actor_id=actor_id,
        after=posts.snapshot(post),
        request_id=req.id,
        ip=ip,
    )


async def _attach_post_media(
    db: AsyncSession,
    post_id: uuid.UUID,
    cover_id: uuid.UUID | None,
    media_ids: list[uuid.UUID],
) -> None:
    ids = [*([cover_id] if cover_id else []), *media_ids]
    found = await media_svc.load_many(db, ids)
    if media_svc.usable_issues(found, ids):
        raise ApplyError("Có ảnh/tài liệu không còn dùng được.")
    media_svc.approve(found.values())
    await media_svc.set_post_media(db, post_id, media_ids)


async def _media_upload(
    db: AsyncSession, req: ChangeRequest, actor_id: uuid.UUID, ip: str | None
) -> uuid.UUID | None:
    data = MediaUploadPayload.model_validate(req.payload)
    ids = [i.media_id for i in data.items]
    found = await media_svc.load_many(db, ids)
    if media_svc.usable_issues(found, ids):
        raise ApplyError("Có ảnh/tài liệu không còn dùng được.")
    person_ids = list(
        dict.fromkeys([*data.person_ids, *([data.avatar_for] if data.avatar_for else [])])
    )
    for item in data.items:
        m = found[item.media_id]
        m.caption = item.caption
        m.taken_y = data.taken_y
        await media_svc.set_people(db, m.id, person_ids)
    media_svc.approve(found.values())
    if data.avatar_for:
        person = await people.get_person(db, data.avatar_for, lock=True)
        if person is None:
            raise ApplyError("Hồ sơ không còn tồn tại.")
        before = person.avatar_media_id
        person.avatar_media_id = data.items[0].media_id
        audit(
            db,
            action="person.updated",
            entity="person",
            entity_id=person.id,
            actor_id=actor_id,
            before={"avatar_media_id": str(before) if before else None},
            after={"avatar_media_id": str(person.avatar_media_id)},
            request_id=req.id,
            ip=ip,
        )
    for mid in ids:
        audit(
            db,
            action="media.approved",
            entity="media",
            entity_id=mid,
            actor_id=actor_id,
            after={"caption": found[mid].caption, "people": [str(p) for p in person_ids]},
            request_id=req.id,
            ip=ip,
        )
    return data.avatar_for or (person_ids[0] if person_ids else None)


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
    if req.kind == RequestKind.PERSON_MERGE:
        return await _merge(db, req, actor_id, ip)
    if req.kind == RequestKind.POST_CREATE:
        await _post_create(db, req, actor_id, ip)
        return None
    if req.kind == RequestKind.MEDIA_UPLOAD:
        return await _media_upload(db, req, actor_id, ip)
    if req.kind == RequestKind.ACCOUNT_LINK:
        return await _account_link(db, req, actor_id, ip)
    raise ApplyError(f"Loại đề xuất chưa hỗ trợ: {req.kind}")
