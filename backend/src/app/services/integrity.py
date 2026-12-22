"""Kiểm tra trùng người & xung đột trước khi gửi và trước khi duyệt đề xuất.

Mỗi vấn đề có mức độ:
- error:   chặn, không thể duyệt.
- warning: admin phải tick "đã kiểm tra" (member muốn gửi phải ghi lý do).
- info:    chỉ để tham khảo.
"""

import uuid
from dataclasses import asdict, dataclass, field
from datetime import date
from difflib import SequenceMatcher
from typing import Any, Literal

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.text import normalize_name
from app.models import ChangeRequest, ParentChild, Person, Union
from app.models.enums import Gender, MediaStatus, ParentKind, RequestKind, RequestStatus
from app.schemas.media import MediaUploadPayload
from app.schemas.person import (
    EDITABLE_FIELDS,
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
from app.services import people

Severity = Literal["error", "warning", "info"]

DUP_RED = 70  # gần như chắc chắn trùng
DUP_YELLOW = 45  # có thể trùng
# Điền tên cho người chưa rõ tên: tên gần như y hệt (≈90%) một người đã có là đáng cảnh báo,
# dù người chưa rõ tên không có năm sinh/cha mẹ để cộng thêm điểm.
DUP_PLACEHOLDER = 55


@dataclass
class Issue:
    code: str
    severity: Severity
    message: str
    person_ids: list[str] = field(default_factory=list)

    def key(self) -> str:
        """Định danh ổn định để admin tick xác nhận (code + người liên quan)."""
        return self.code + ":" + ",".join(sorted(self.person_ids))

    def as_dict(self) -> dict[str, Any]:
        return {**asdict(self), "key": self.key()}


@dataclass
class Candidate:
    """Người có thể trùng — hiện ngay trong form để người dùng chọn 'đúng là người này'."""

    id: str
    full_name: str
    birth_y: int | None
    death_y: int | None
    generation: int | None
    score: int
    reasons: list[str]
    placeholder: bool = False  # người "Chưa rõ tên" có thể chính là người đang nhập
    context: str | None = None


@dataclass
class Facts:
    """Thông tin của người đang được thêm/sửa, gom từ payload + dữ liệu hiện có."""

    full_name: str
    alt_names: list[str]
    gender: Gender | None
    birth_y: int | None
    death_y: int | None
    is_living: bool
    birth_order: int | None
    generation: int | None
    parent_ids: list[uuid.UUID]
    spouse_ids: list[uuid.UUID]


def _years(a: int | None, b: int | None) -> int | None:
    return None if a is None or b is None else a - b


# ---------- Dò trùng ----------

_SIMILAR = text(
    """
    SELECT id, full_name, birth_y, death_y, gender, generation,
           GREATEST(similarity(name_normalized, :q), word_similarity(:q, name_normalized)) AS sim
    FROM persons
    WHERE deleted_at IS NULL AND NOT is_placeholder AND NOT (id = ANY(:exclude))
      AND (name_normalized % :q OR :q <% name_normalized)
    ORDER BY sim DESC
    LIMIT 25
    """
)


async def find_duplicates(
    db: AsyncSession, facts: Facts, *, exclude: list[uuid.UUID]
) -> list[Candidate]:
    q = normalize_name(facts.full_name)
    if not q:
        return []
    rows = (await db.execute(_SIMILAR, {"q": q, "exclude": exclude or [uuid.uuid4()]})).all()
    if not rows:
        return []
    ids = [r.id for r in rows]
    parent_rows = await db.execute(
        select(ParentChild.child_id, ParentChild.parent_id).where(ParentChild.child_id.in_(ids))
    )
    parents: dict[uuid.UUID, set[uuid.UUID]] = {}
    for r in parent_rows:
        parents.setdefault(r.child_id, set()).add(r.parent_id)
    union_rows = await db.execute(
        select(Union.partner_a_id, Union.partner_b_id).where(
            (Union.partner_a_id.in_(ids)) | (Union.partner_b_id.in_(ids))
        )
    )
    spouses: dict[uuid.UUID, set[uuid.UUID]] = {}
    for r in union_rows:
        spouses.setdefault(r.partner_a_id, set()).add(r.partner_b_id)
        spouses.setdefault(r.partner_b_id, set()).add(r.partner_a_id)

    out: list[Candidate] = []
    for r in rows:
        if (
            facts.gender
            and facts.gender != Gender.UNKNOWN
            and r.gender
            not in (
                facts.gender,
                Gender.UNKNOWN,
            )
        ):
            continue
        # (điểm, lý do hiển thị) — lý do None thì chỉ trừ điểm, không hiển thị.
        signals: list[tuple[int, str | None]] = [
            (round(r.sim * 60), f"Tên giống {round(r.sim * 100)}%")
        ]
        dy = _years(facts.birth_y, r.birth_y)
        if dy is not None:
            if abs(dy) <= 1:
                signals.append((20, "Cùng năm sinh"))
            elif abs(dy) <= 3:
                signals.append((10, f"Năm sinh lệch {abs(dy)} năm"))
            elif abs(dy) > 10:
                signals.append((-30, None))
        dd = _years(facts.death_y, r.death_y)
        if dd is not None:
            if abs(dd) <= 1:
                signals.append((10, "Cùng năm mất"))
            elif abs(dd) > 5:
                signals.append((-20, None))
        if set(facts.parent_ids) & parents.get(r.id, set()):
            signals.append((30, "Cùng cha/mẹ"))
        if set(facts.spouse_ids) & spouses.get(r.id, set()):
            signals.append((30, "Cùng vợ/chồng"))
        if facts.generation is not None and r.generation is not None:
            if facts.generation == r.generation:
                signals.append((5, "Cùng đời"))
            elif abs(facts.generation - r.generation) > 1:
                signals.append((-15, None))
        score = sum(points for points, _ in signals)
        reasons = [reason for _, reason in signals if reason]
        if score >= DUP_YELLOW:
            out.append(
                Candidate(
                    id=str(r.id),
                    full_name=r.full_name,
                    birth_y=r.birth_y,
                    death_y=r.death_y,
                    generation=r.generation,
                    score=score,
                    reasons=reasons,
                )
            )
    out.sort(key=lambda c: -c.score)
    return out[:5]


async def _pending_duplicates(
    db: AsyncSession, facts: Facts, *, exclude_request: uuid.UUID | None
) -> list[Issue]:
    """Đề xuất thêm người khác đang chờ duyệt có vẻ là cùng một người."""
    q = normalize_name(facts.full_name)
    stmt = select(ChangeRequest).where(
        ChangeRequest.kind == RequestKind.PERSON_CREATE,
        ChangeRequest.status == RequestStatus.PENDING,
    )
    if exclude_request:
        stmt = stmt.where(ChangeRequest.id != exclude_request)
    issues = []
    for req in (await db.execute(stmt)).scalars():
        other = req.payload.get("person", {})
        ratio = SequenceMatcher(None, q, normalize_name(other.get("full_name", ""))).ratio()
        rel_person = req.payload.get("relation", {}).get("person_id")
        same_anchor = rel_person and rel_person in {
            str(i) for i in facts.parent_ids + facts.spouse_ids
        }
        if ratio >= 0.85 and (
            same_anchor or _years(facts.birth_y, other.get("birth_y")) in (0, None)
        ):
            issues.append(
                Issue(
                    "duplicate_pending",
                    "warning",
                    f'Có đề xuất khác đang chờ duyệt thêm "{other.get("full_name")}" — '
                    "có thể là cùng một người.",
                    [str(req.id)],
                )
            )
    return issues


# ---------- Kiểm tra logic ----------


def _plausibility(facts: Facts, parents: list[Person], spouses: list[Person]) -> list[Issue]:
    issues: list[Issue] = []
    by, dy = facts.birth_y, facts.death_y
    if by and dy and dy < by:
        issues.append(Issue("death_before_birth", "warning", "Năm mất trước năm sinh."))
    if facts.is_living and by and by < date.today().year - 110:
        issues.append(Issue("living_but_old", "info", "Đánh dấu còn sống nhưng đã hơn 110 tuổi."))
    for p in parents:
        pid = [str(p.id)]
        age = _years(by, p.birth_y)
        if age is not None:
            if age <= 0:
                issues.append(
                    Issue("born_before_parent", "warning", f"Sinh trước cả {p.full_name}.", pid)
                )
            elif age < 13:
                issues.append(
                    Issue(
                        "parent_too_young",
                        "warning",
                        f"{p.full_name} mới {age} tuổi khi sinh người này.",
                        pid,
                    )
                )
            elif age > (55 if p.gender == Gender.FEMALE else 80):
                issues.append(
                    Issue(
                        "parent_too_old",
                        "warning",
                        f"{p.full_name} đã {age} tuổi khi sinh người này.",
                        pid,
                    )
                )
            elif age >= 50:
                issues.append(
                    Issue(
                        "possible_missing_generation",
                        "info",
                        f"{p.full_name} đã {age} tuổi khi sinh người này — có thể còn thiếu "
                        'một đời ở giữa. Nếu vậy, hãy chọn kiểu "cháu/chắt của".',
                        pid,
                    )
                )
        after_death = _years(by, p.death_y)
        if after_death is not None:
            limit = 0 if p.gender == Gender.FEMALE else 1
            if after_death > limit:
                issues.append(
                    Issue(
                        "born_after_parent_death",
                        "warning",
                        f"Sinh sau khi {p.full_name} đã mất ({after_death} năm).",
                        pid,
                    )
                )
        if facts.generation is not None and p.in_clan and p.generation is not None:
            if facts.generation != p.generation + 1:
                issues.append(
                    Issue(
                        "generation_mismatch",
                        "warning",
                        f"Đời thứ {facts.generation} không khớp với cha/mẹ "
                        f"{p.full_name} (đời {p.generation}).",
                        pid,
                    )
                )
    for s in spouses:
        gap = _years(by, s.birth_y)
        if gap is not None and abs(gap) > 30:
            issues.append(
                Issue(
                    "spouse_age_gap",
                    "warning",
                    f"Chênh {abs(gap)} tuổi với {s.full_name}.",
                    [str(s.id)],
                )
            )
    return issues


async def _sibling_order(db: AsyncSession, facts: Facts, self_id: uuid.UUID | None) -> list[Issue]:
    if not facts.birth_order or not facts.parent_ids:
        return []
    stmt = (
        select(Person)
        .join(ParentChild, ParentChild.child_id == Person.id)
        .where(
            ParentChild.parent_id.in_(facts.parent_ids),
            Person.birth_order == facts.birth_order,
            Person.deleted_at.is_(None),
        )
    )
    if self_id:
        stmt = stmt.where(Person.id != self_id)
    clash = (await db.execute(stmt)).scalars().first()
    if clash:
        return [
            Issue(
                "birth_order_taken",
                "warning",
                f"{clash.full_name} cũng được ghi là con thứ {facts.birth_order}.",
                [str(clash.id)],
            )
        ]
    return []


async def _parent_slot(
    db: AsyncSession, child_id: uuid.UUID | None, parent: Person, kind: ParentKind
) -> list[Issue]:
    """Một người chỉ có 1 cha ruột và 1 mẹ ruột."""
    if child_id is None or kind != ParentKind.BIOLOGICAL:
        return []
    existing = [
        (p, pc)
        for p, pc in await people.parents_of(db, child_id)
        if pc.kind == ParentKind.BIOLOGICAL
    ]
    same_role = [p for p, _ in existing if p.gender == parent.gender != Gender.UNKNOWN]
    if same_role or len(existing) >= 2:
        role = "cha" if parent.gender == Gender.MALE else "mẹ"
        names = ", ".join(p.full_name for p, _ in existing)
        return [
            Issue(
                "too_many_parents",
                "error",
                f"Người này đã có {role} ruột ({names}). "
                "Muốn chuyển nhánh, hãy xoá quan hệ cũ trước.",
                [str(p.id) for p, _ in existing],
            )
        ]
    return []


async def _cycle(db: AsyncSession, parent_id: uuid.UUID, child_id: uuid.UUID) -> list[Issue]:
    if parent_id == child_id:
        return [Issue("self_relation", "error", "Không thể nối một người với chính họ.")]
    if await people.is_ancestor(db, child_id, parent_id):
        return [
            Issue(
                "cycle",
                "error",
                "Quan hệ này làm một người trở thành tổ tiên của chính mình.",
                [str(parent_id), str(child_id)],
            )
        ]
    return []


async def _direct_line_union(db: AsyncSession, a: uuid.UUID, b: uuid.UUID) -> list[Issue]:
    if a == b:
        return [Issue("self_relation", "error", "Không thể nối một người với chính họ.")]
    if await people.is_ancestor(db, a, b) or await people.is_ancestor(db, b, a):
        return [
            Issue(
                "union_with_direct_line",
                "error",
                "Hai người có quan hệ trực hệ (tổ tiên – hậu duệ), không thể là vợ chồng.",
                [str(a), str(b)],
            )
        ]
    return []


async def _subtree_attach(
    db: AsyncSession, child: Person, parent: Person, gap: int = 1
) -> list[Issue]:
    """Gắn một người đã có con cháu vào dưới một người khác = gộp cả nhánh."""
    sub = await people.descendants(db, child.id)
    issues = []
    if len(sub) > 1:
        issues.append(
            Issue(
                "subtree_attach",
                "warning",
                f"Thao tác này gắn cả nhánh {len(sub)} người của {child.full_name} "
                f"vào dưới {parent.full_name}.",
                [str(child.id), str(parent.id)],
            )
        )
    if parent.in_clan and parent.generation and child.generation:
        if child.generation != parent.generation + gap:
            issues.append(
                Issue(
                    "generation_renumber",
                    "warning",
                    f"Đời thứ của {child.full_name} và cả nhánh sẽ được đánh lại "
                    f"(từ đời {child.generation} thành đời {parent.generation + gap}).",
                    [str(child.id)],
                )
            )
    return issues


def _missing(person_id: uuid.UUID) -> Issue:
    return Issue(
        "target_missing",
        "error",
        "Người liên quan không còn tồn tại (đã bị xoá hoặc gộp).",
        [str(person_id)],
    )


# ---------- Điểm vào ----------


@dataclass
class CheckResult:
    issues: list[Issue]
    candidates: list[Candidate]

    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if i.severity == "error"]

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.severity == "warning"]

    def as_dict(self) -> dict[str, Any]:
        return {
            "issues": [i.as_dict() for i in self.issues],
            "candidates": [asdict(c) for c in self.candidates],
        }


async def check(
    db: AsyncSession,
    kind: RequestKind,
    payload: dict[str, Any],
    *,
    base_snapshot: dict[str, Any] | None = None,
    request_id: uuid.UUID | None = None,
) -> CheckResult:
    if kind == RequestKind.PERSON_CREATE:
        return await _check_create(db, PersonCreatePayload.model_validate(payload), request_id)
    if kind == RequestKind.PERSON_UPDATE:
        return await _check_update(db, PersonUpdatePayload.model_validate(payload), base_snapshot)
    if kind == RequestKind.PERSON_DELETE:
        return await _check_delete(db, PersonDeletePayload.model_validate(payload))
    if kind in (RequestKind.RELATION_CREATE, RequestKind.RELATION_DELETE):
        return await _check_relation(db, kind, RelationPayload.model_validate(payload))
    if kind == RequestKind.PERSON_MERGE:
        return await _check_merge(db, PersonMergePayload.model_validate(payload))
    if kind in (RequestKind.MEDIA_UPLOAD, RequestKind.POST_CREATE):
        return await _check_media(db, kind, payload)
    if kind == RequestKind.ACCOUNT_LINK:
        return await _check_account_link(db, AccountLinkPayload.model_validate(payload))
    return CheckResult([], [])


async def _check_account_link(db: AsyncSession, p: AccountLinkPayload) -> CheckResult:
    from app.models import User

    person = await people.get_person(db, p.person_id)
    if person is None:
        return CheckResult([_missing(p.person_id)], [])
    issues: list[Issue] = []
    if person.is_placeholder:
        issues.append(
            Issue(
                "placeholder_claim",
                "error",
                "Hồ sơ này chưa có tên. Hãy bổ sung thông tin (Sửa thông tin) trước rồi mới nhận.",
                [str(person.id)],
            )
        )
    linked = (await db.execute(select(User.full_name).where(User.person_id == person.id))).first()
    if linked:
        issues.append(
            Issue(
                "already_claimed",
                "error",
                f"Hồ sơ {person.full_name} đã gắn với tài khoản {linked[0]}.",
                [str(person.id)],
            )
        )
    namesakes = (
        await db.execute(
            select(func.count()).where(
                Person.name_normalized == person.name_normalized,
                Person.id != person.id,
                Person.deleted_at.is_(None),
            )
        )
    ).scalar_one()
    if namesakes:
        issues.append(
            Issue(
                "claim_namesake",
                "info",
                f"Trong cây có {namesakes} người khác trùng tên {person.full_name} — kiểm tra "
                "năm sinh, cha mẹ cho đúng người.",
                [str(person.id)],
            )
        )
    return CheckResult(issues, [])


async def _check_media(db: AsyncSession, kind: RequestKind, payload: dict[str, Any]) -> CheckResult:
    """Ảnh/tài liệu còn dùng được không, người được gắn còn không, ảnh có trùng thư viện không."""
    from app.services import media as media_svc

    ids = media_svc.ids_in_payload(kind.value, payload)
    found = await media_svc.load_many(db, ids)
    issues = [
        Issue(i["code"], "error", i["message"], i["refs"])
        for i in media_svc.usable_issues(found, ids)
    ]
    if kind == RequestKind.MEDIA_UPLOAD:
        p = MediaUploadPayload.model_validate(payload)
        person_ids = list(dict.fromkeys([*p.person_ids, *([p.avatar_for] if p.avatar_for else [])]))
        alive = set(
            (
                await db.execute(
                    select(Person.id).where(Person.id.in_(person_ids), Person.deleted_at.is_(None))
                )
            ).scalars()
        )
        issues += [_missing(pid) for pid in person_ids if pid not in alive]
        if p.avatar_for and found.get(p.items[0].media_id) is not None:
            if media_svc.kind_of(found[p.items[0].media_id]) != "image":
                issues.append(
                    Issue("avatar_not_image", "error", "Ảnh đại diện phải là ảnh, không phải PDF.")
                )
    if kind == RequestKind.POST_CREATE and payload.get("cover_media_id"):
        cover = found.get(uuid.UUID(payload["cover_media_id"]))
        if cover is not None and media_svc.kind_of(cover) != "image":
            issues.append(Issue("cover_not_image", "error", "Ảnh bìa phải là ảnh, không phải PDF."))
    for new, old in await media_svc.duplicates_of(
        db, [m for m in found.values() if m.status != MediaStatus.APPROVED]
    ):
        issues.append(
            Issue(
                "media_duplicate",
                "warning",
                f'File "{new.filename or "không tên"}" giống hệt một file đã có trong thư viện.',
                [str(new.id), str(old.id)],
            )
        )
    return CheckResult(issues, [])


def _gender_fits(p: Person, gender: Gender | None) -> bool:
    return p.gender == Gender.UNKNOWN or gender in (None, Gender.UNKNOWN) or p.gender == gender


async def _placeholder_context(db: AsyncSession, p: Person) -> str:
    """ "con ông A · cha/mẹ của B, C" — để người dùng biết người chưa rõ tên này ở đâu."""
    parts = []
    parents = [x for x, _ in await people.parents_of(db, p.id) if not x.is_placeholder]
    if parents:
        parts.append("con " + " và ".join(people.title(x.gender, x.full_name) for x in parents[:2]))
    kids = [x for x, _ in await people.children_of(db, p.id)]
    if kids:
        role = {"male": "cha", "female": "mẹ"}.get(p.gender.value, "cha/mẹ")
        parts.append(f"{role} của " + ", ".join(x.full_name for x in kids[:3]))
    return " · ".join(parts)


async def _as_candidate(db: AsyncSession, p: Person, reason: str) -> Candidate:
    return Candidate(
        id=str(p.id),
        full_name=p.full_name,
        birth_y=p.birth_y,
        death_y=p.death_y,
        generation=p.generation,
        score=0,
        reasons=[reason],
        placeholder=True,
        context=await _placeholder_context(db, p),
    )


async def _placeholder_chain(db: AsyncSession, anchor: Person, depth: int) -> list[Person]:
    """Những người "Chưa rõ tên" là hậu duệ (qua toàn người chưa rõ tên) của anchor, cách
    đúng `depth` đời — có thể người mới thuộc cùng chuỗi đó."""
    level = [anchor]
    for _ in range(depth):
        nxt: list[Person] = []
        for x in level:
            nxt += [c for c, _ in await people.children_of(db, x.id) if c.is_placeholder]
        level = nxt
        if not level:
            break
    return level


def _gap_plausibility(anchor: Person, by: int | None, gap: int) -> list[Issue]:
    years = _years(by, anchor.birth_y)
    if years is None:
        return []
    per = years / gap
    if years <= 0 or per < 14 or per > 60:
        return [
            Issue(
                "descendant_gap_unlikely",
                "warning",
                f"Sinh năm {by}, cách {anchor.full_name} ({anchor.birth_y}) {years} năm — "
                f"khó khớp với {gap} đời. Kiểm tra lại số đời hoặc năm sinh.",
                [str(anchor.id)],
            )
        ]
    return []


async def _check_create(
    db: AsyncSession, p: PersonCreatePayload, request_id: uuid.UUID | None
) -> CheckResult:
    rel, data = p.relation, p.person
    issues: list[Issue] = []
    anchor = await people.get_person(db, rel.person_id) if rel.person_id else None
    if rel.type not in ("root", "unattached") and anchor is None:
        return CheckResult([_missing(rel.person_id)], [])  # type: ignore[arg-type]

    parents: list[Person] = []
    spouses: list[Person] = []
    placeholder_cands: list[Candidate] = []
    generation: int | None = None
    if p.link_me:
        issues.append(
            Issue(
                "link_me",
                "info",
                "Người gửi cho biết đây là chính mình: duyệt xong sẽ gắn "
                "hồ sơ này vào tài khoản của họ.",
            )
        )
    if rel.type == "root":
        if await people.founder_id(db):
            issues.append(
                Issue("root_exists", "error", "Cây đã có Thủy tổ. Hãy thêm người vào nhánh cụ thể.")
            )
        generation = 1
    elif rel.type == "child_of":
        if anchor is None:
            return CheckResult([_missing(rel.person_id)], [])  # type: ignore[arg-type]
        parents.append(anchor)
        if rel.other_parent_id:
            other = await people.get_person(db, rel.other_parent_id)
            if other is None:
                issues.append(_missing(rel.other_parent_id))
            else:
                spouse_ids = {s.id for s, _ in await people.spouses_of(db, anchor.id)}
                if other.id not in spouse_ids:
                    issues.append(
                        Issue(
                            "other_parent_not_spouse",
                            "error",
                            f"{other.full_name} chưa được ghi là vợ/chồng của {anchor.full_name}.",
                            [str(other.id)],
                        )
                    )
                parents.append(other)
        clan_parent = next((x for x in parents if x.in_clan), anchor)
        generation = clan_parent.generation + 1 if clan_parent.generation else None
        for p, _ in await people.children_of(db, anchor.id):
            if p.is_placeholder and _gender_fits(p, data.gender):
                placeholder_cands.append(await _as_candidate(db, p, "con chưa rõ tên"))
        if placeholder_cands:
            issues.append(
                Issue(
                    "placeholder_match",
                    "info",
                    f'{anchor.full_name} có người con "Chưa rõ tên" — có thể chính là người '
                    "đang nhập.",
                    [c.id for c in placeholder_cands],
                )
            )
    elif rel.type == "spouse_of":
        if anchor is None:
            return CheckResult([_missing(rel.person_id)], [])  # type: ignore[arg-type]
        spouses.append(anchor)
        generation = anchor.generation
    elif rel.type == "descendant_of":
        if anchor is None or rel.gap is None:
            return CheckResult([_missing(rel.person_id)], [])  # type: ignore[arg-type]
        generation = anchor.generation + rel.gap if anchor.generation else None
        issues.append(
            Issue(
                "placeholder_created",
                "info",
                f'Sẽ tạo {rel.gap - 1} người "Chưa rõ tên" ở giữa {anchor.full_name} và '
                "người này để giữ đúng số đời. Ai biết thì bổ sung thông tin sau.",
                [str(anchor.id)],
            )
        )
        issues += _gap_plausibility(anchor, data.birth_y, rel.gap)
        existing_chain = [
            p
            for p in await _placeholder_chain(db, anchor, rel.gap - 1)
            if _gender_fits(p, rel.placeholder_gender)
        ]
        for p in existing_chain:
            placeholder_cands.append(
                await _as_candidate(db, p, "nếu cùng cha/mẹ thì gắn làm con người này")
            )
        if existing_chain:
            issues.append(
                Issue(
                    "placeholder_existing",
                    "warning",
                    f'{anchor.full_name} đã có người "Chưa rõ tên" ở đời này. Nếu người mới '
                    'là anh chị em ruột với con của người đó, hãy chọn "con của" người chưa '
                    "rõ tên ấy thay vì tạo thêm.",
                    [str(p.id) for p in existing_chain],
                )
            )
    elif rel.type == "unattached":
        issues.append(
            Issue(
                "unattached",
                "warning",
                'Người này chưa nối vào cây — sẽ nằm trong "Nhánh chờ nối" tới khi ban quản '
                "trị nối vào đúng chỗ.",
            )
        )
    elif rel.type == "parent_of":
        if anchor is None:
            return CheckResult([_missing(rel.person_id)], [])  # type: ignore[arg-type]
        all_parents = [x for x, _ in await people.parents_of(db, anchor.id)]
        fits = [x for x in all_parents if x.is_placeholder and _gender_fits(x, data.gender)]
        for x in fits:
            placeholder_cands.append(await _as_candidate(db, x, "cha/mẹ chưa rõ tên"))
        if fits:
            exact = [x for x in fits if x.gender == data.gender != Gender.UNKNOWN]
            issues.append(
                Issue(
                    "placeholder_match",
                    "error" if exact else "warning",
                    f'{anchor.full_name} đã có cha/mẹ "Chưa rõ tên". Nếu đây chính là người '
                    'đó, hãy chọn "Điền vào người chưa rõ tên" thay vì tạo người mới.',
                    [str(x.id) for x in fits],
                )
            )
        existing = [x for x in all_parents if x not in fits]
        same_role = [x for x in existing if x.gender == data.gender != Gender.UNKNOWN]
        if same_role or len(existing) >= 2:
            issues.append(
                Issue(
                    "too_many_parents",
                    "error",
                    f"{anchor.full_name} đã có đủ cha/mẹ trong cây.",
                    [str(x.id) for x in existing],
                )
            )
        if anchor.in_clan and not all_parents and anchor.id == await people.founder_id(db):
            issues.append(
                Issue(
                    "generation_shift",
                    "warning",
                    f"Thêm cha/mẹ cho {anchor.full_name} (đời cao nhất): toàn bộ đời thứ "
                    "trong cây sẽ tăng thêm 1.",
                    [str(anchor.id)],
                )
            )

    facts = Facts(
        full_name=data.full_name or "",
        alt_names=data.alt_names or [],
        gender=data.gender,
        birth_y=data.birth_y,
        death_y=data.death_y,
        is_living=data.is_living if data.is_living is not None else data.death_y is None,
        birth_order=data.birth_order,
        generation=generation,
        parent_ids=[x.id for x in parents],
        spouse_ids=[x.id for x in spouses],
    )
    issues += _plausibility(facts, parents, spouses)
    issues += await _sibling_order(db, facts, None)
    candidates = await find_duplicates(db, facts, exclude=[])
    for c in candidates:
        red = c.score >= DUP_RED
        issues.append(
            Issue(
                "possible_duplicate",
                "warning",
                f"{'Rất có thể' if red else 'Có thể'} trùng với {c.full_name}"
                f"{f' (sinh {c.birth_y})' if c.birth_y else ''}: {', '.join(c.reasons)}.",
                [c.id],
            )
        )
    issues += await _pending_duplicates(db, facts, exclude_request=request_id)
    return CheckResult(issues, placeholder_cands + candidates)


async def _check_update(
    db: AsyncSession, p: PersonUpdatePayload, base: dict[str, Any] | None
) -> CheckResult:
    person = await people.get_person(db, p.person_id)
    if person is None:
        return CheckResult([_missing(p.person_id)], [])
    changes = p.changes.model_dump(exclude_unset=True, mode="json")
    if not changes:
        return CheckResult([Issue("no_changes", "error", "Không có thay đổi nào.")], [])
    issues: list[Issue] = []

    # Xung đột đồng thời: trường muốn sửa đã bị người khác sửa sau khi gửi đề xuất.
    if base and base.get("version") is not None and base["version"] != person.version:
        current = await people.snapshot(db, person)
        for f in changes:
            if f in base.get("fields", {}) and base["fields"][f] != current.get(f):
                issues.append(
                    Issue(
                        "stale_field",
                        "warning",
                        f'Trường "{f}" đã bị sửa sau khi đề xuất được gửi '
                        f"(lúc gửi: {base['fields'][f]!r}, hiện tại: {current.get(f)!r}).",
                        [str(person.id), f],
                    )
                )

    merged = PersonData.model_validate({**_current_basic(person), **changes})
    parents = [x for x, _ in await people.parents_of(db, person.id)]
    spouses = [x for x, _ in await people.spouses_of(db, person.id)]
    facts = Facts(
        full_name=merged.full_name or person.full_name,
        alt_names=merged.alt_names or [],
        gender=merged.gender,
        birth_y=merged.birth_y,
        death_y=merged.death_y,
        is_living=bool(merged.is_living),
        birth_order=merged.birth_order,
        generation=person.generation,
        parent_ids=[x.id for x in parents],
        spouse_ids=[x.id for x in spouses],
    )
    issues += [i for i in _plausibility(facts, parents, spouses) if i.code != "generation_mismatch"]
    issues += await _sibling_order(db, facts, person.id)
    if changes.get("avatar_media_id"):
        from app.services import media as media_svc

        mid = uuid.UUID(changes["avatar_media_id"])
        found = await media_svc.load_many(db, [mid])
        bad = media_svc.usable_issues(found, [mid])
        issues += [Issue(i["code"], "error", i["message"], i["refs"]) for i in bad]
        if not bad and media_svc.kind_of(found[mid]) != "image":
            issues.append(Issue("avatar_not_image", "error", "Ảnh đại diện phải là ảnh."))
    if (
        "gender" in changes
        and changes["gender"] != person.gender.value
        and person.gender != Gender.UNKNOWN
    ):
        issues.append(
            Issue(
                "gender_change",
                "warning",
                "Đổi giới tính có thể làm sai vai trò cha/mẹ trong các quan hệ hiện có.",
                [str(person.id)],
            )
        )
    candidates: list[Candidate] = []
    if "full_name" in changes and person.is_placeholder:
        # Điền tên cho người "Chưa rõ tên": nếu người đó đã có sẵn ở chỗ khác trong cây thì
        # nên gộp hai hồ sơ (giữ hồ sơ có sẵn) thay vì để hai người trùng nhau.
        candidates = await find_duplicates(db, facts, exclude=[person.id])
        issues += [
            Issue(
                "placeholder_is_existing",
                "warning",
                f"Có thể người chưa rõ tên này chính là {c.full_name}"
                f"{f' (sinh {c.birth_y})' if c.birth_y else ''} đã có trong cây — nếu đúng, hãy "
                "gộp hai hồ sơ thay vì điền tên.",
                [c.id],
            )
            for c in candidates
            if c.score >= DUP_PLACEHOLDER
        ]
    elif "full_name" in changes:
        candidates = await find_duplicates(db, facts, exclude=[person.id])
        issues += [
            Issue(
                "possible_duplicate",
                "warning",
                f"Tên mới giống {c.full_name}: {', '.join(c.reasons)}.",
                [c.id],
            )
            for c in candidates
            if c.score >= DUP_RED
        ]
    return CheckResult(issues, candidates)


def _current_basic(p: Person) -> dict[str, Any]:
    keys = [f for f in EDITABLE_FIELDS if f not in ("education", "descriptions", "avatar_media_id")]
    out = {}
    for k in keys:
        v = getattr(p, k)
        out[k] = v.value if hasattr(v, "value") else v
    return out


async def _check_delete(db: AsyncSession, p: PersonDeletePayload) -> CheckResult:
    person = await people.get_person(db, p.person_id)
    if person is None:
        return CheckResult([_missing(p.person_id)], [])
    issues = []
    children = await people.children_of(db, person.id)
    if children:
        issues.append(
            Issue(
                "has_children",
                "error",
                f"{person.full_name} còn {len(children)} người con trong cây. "
                "Hãy xử lý (xoá hoặc chuyển) các con trước.",
                [str(c.id) for c, _ in children],
            )
        )
    founder = await people.founder_id(db)
    if founder == person.id:
        issues.append(
            Issue("delete_founder", "warning", "Đây là Thủy tổ của cây.", [str(person.id)])
        )
    return CheckResult(issues, [])


async def _check_descendant_link(
    db: AsyncSession, ancestor: Person, child: Person, rel: ParentChildRel
) -> CheckResult:
    """Nối một người đã có làm cháu/chắt của `ancestor` (chưa biết các đời ở giữa)."""
    issues = await _cycle(db, ancestor.id, child.id)
    if await people.parents_of(db, child.id):
        issues.append(
            Issue(
                "has_parents",
                "error",
                f"{child.full_name} đã có cha/mẹ trong cây — hãy nối cha/mẹ đó lên thay vì nối "
                f"{child.full_name}.",
                [str(child.id)],
            )
        )
    issues.append(
        Issue(
            "placeholder_created",
            "info",
            f'Sẽ tạo {rel.gap - 1} người "Chưa rõ tên" ở giữa {ancestor.full_name} và '
            f"{child.full_name} để giữ đúng số đời.",
            [str(ancestor.id)],
        )
    )
    issues += _gap_plausibility(ancestor, child.birth_y, rel.gap)
    chain = [
        p
        for p in await _placeholder_chain(db, ancestor, rel.gap - 1)
        if _gender_fits(p, rel.placeholder_gender)
    ]
    if chain:
        issues.append(
            Issue(
                "placeholder_existing",
                "warning",
                f'{ancestor.full_name} đã có người "Chưa rõ tên" ở đời này. Nếu cùng cha/mẹ '
                'với con của người đó, hãy chọn "Cha/mẹ" là người chưa rõ tên ấy.',
                [str(p.id) for p in chain],
            )
        )
    issues += await _subtree_attach(db, child, ancestor, rel.gap)
    return CheckResult(issues, [])


async def _check_relation(db: AsyncSession, kind: RequestKind, p: RelationPayload) -> CheckResult:
    rel = p.relation
    issues: list[Issue] = []
    if isinstance(rel, ParentChildRel):
        parent = await people.get_person(db, rel.parent_id)
        child = await people.get_person(db, rel.child_id)
        for pid, obj in ((rel.parent_id, parent), (rel.child_id, child)):
            if obj is None:
                issues.append(_missing(pid))
        if issues:
            return CheckResult(issues, [])
        if parent is None or child is None:
            return CheckResult(issues, [])
        exists = await db.get(ParentChild, (rel.parent_id, rel.child_id))
        if kind == RequestKind.RELATION_DELETE:
            if rel.gap > 1:
                return CheckResult(
                    [Issue("invalid_relation", "error", "Chỉ gỡ được quan hệ cha/mẹ – con.")], []
                )
            if exists is None:
                return CheckResult(
                    [Issue("not_related", "error", "Quan hệ này không tồn tại.")], []
                )
            sub = await people.descendants(db, child.id)
            others = [x for x, _ in await people.parents_of(db, child.id) if x.id != parent.id]
            if not any(o.in_clan for o in others) and child.in_clan:
                issues.append(
                    Issue(
                        "detach_subtree",
                        "warning",
                        f"{child.full_name} và {len(sub) - 1} hậu duệ sẽ tách khỏi cây chính.",
                        [str(child.id)],
                    )
                )
            return CheckResult(issues, [])
        if rel.gap > 1:
            return await _check_descendant_link(db, parent, child, rel)
        if exists is not None:
            return CheckResult([Issue("already_related", "error", "Quan hệ này đã có.")], [])
        issues += await _cycle(db, parent.id, child.id)
        issues += await _parent_slot(db, child.id, parent, rel.kind)
        issues += await _subtree_attach(db, child, parent)
        facts = Facts(
            full_name=child.full_name,
            alt_names=child.alt_names,
            gender=child.gender,
            birth_y=child.birth_y,
            death_y=child.death_y,
            is_living=child.is_living,
            birth_order=child.birth_order,
            generation=None,
            parent_ids=[parent.id],
            spouse_ids=[],
        )
        issues += _plausibility(facts, [parent], [])
        return CheckResult(issues, [])

    if not isinstance(rel, UnionRel):
        return CheckResult([Issue("invalid_relation", "error", "Quan hệ không hợp lệ.")], [])
    a = await people.get_person(db, rel.partner_a_id)
    b = await people.get_person(db, rel.partner_b_id)
    for pid, obj in ((rel.partner_a_id, a), (rel.partner_b_id, b)):
        if obj is None:
            issues.append(_missing(pid))
    if issues:
        return CheckResult(issues, [])
    if a is None or b is None:
        return CheckResult(issues, [])
    existing = (
        await db.execute(
            select(Union).where(
                ((Union.partner_a_id == a.id) & (Union.partner_b_id == b.id))
                | ((Union.partner_a_id == b.id) & (Union.partner_b_id == a.id))
            )
        )
    ).scalar_one_or_none()
    if kind == RequestKind.RELATION_DELETE:
        if existing is None:
            return CheckResult([Issue("not_related", "error", "Quan hệ này không tồn tại.")], [])
        return CheckResult([], [])
    if existing is not None:
        return CheckResult([Issue("already_related", "error", "Hai người đã là vợ chồng.")], [])
    issues += await _direct_line_union(db, a.id, b.id)
    gap = _years(a.birth_y, b.birth_y)
    if gap is not None and abs(gap) > 30:
        issues.append(
            Issue(
                "spouse_age_gap",
                "warning",
                f"Hai người chênh {abs(gap)} tuổi.",
                [str(a.id), str(b.id)],
            )
        )
    return CheckResult(issues, [])


async def _check_merge(db: AsyncSession, p: PersonMergePayload) -> CheckResult:
    """Gộp hai hồ sơ: chặn khi gộp sẽ làm hỏng cây, cảnh báo khi thông tin khác nhau nhiều."""
    keep = await people.get_person(db, p.keep_id)
    remove = await people.get_person(db, p.remove_id)
    if keep is None:
        return CheckResult([_missing(p.keep_id)], [])
    if remove is None:
        return CheckResult([_missing(p.remove_id)], [])
    ids = [str(keep.id), str(remove.id)]
    issues: list[Issue] = []
    if keep.id == remove.id:
        return CheckResult([Issue("merge_same", "error", "Hai hồ sơ là một.", ids)], [])
    if await people.is_ancestor(db, keep.id, remove.id) or await people.is_ancestor(
        db, remove.id, keep.id
    ):
        issues.append(
            Issue(
                "merge_lineal",
                "error",
                "Một người là tổ tiên của người kia — không thể là cùng một người.",
                ids,
            )
        )
    parents = {pp.id for pp, _ in await people.parents_of(db, keep.id)} | {
        pp.id for pp, _ in await people.parents_of(db, remove.id)
    }
    parents -= {keep.id, remove.id}
    if len(parents) > 2:
        issues.append(
            Issue(
                "merge_too_many_parents",
                "error",
                f"Sau khi gộp sẽ có {len(parents)} cha/mẹ. Hãy gỡ bớt quan hệ cha mẹ sai trước.",
                ids + [str(x) for x in parents],
            )
        )
    elif len(parents) == 2:
        keep_parents = {pp.id for pp, _ in await people.parents_of(db, keep.id)}
        remove_parents = {pp.id for pp, _ in await people.parents_of(db, remove.id)}
        if keep_parents and remove_parents and keep_parents != remove_parents:
            issues.append(
                Issue(
                    "merge_different_parents",
                    "warning",
                    "Hai hồ sơ đang có cha/mẹ khác nhau — kiểm tra kỹ đây có thật là một người.",
                    ids,
                )
            )
    if keep.gender != remove.gender and Gender.UNKNOWN not in (keep.gender, remove.gender):
        issues.append(Issue("merge_gender", "warning", "Hai hồ sơ khác giới tính.", ids))
    if keep.birth_y and remove.birth_y and abs(keep.birth_y - remove.birth_y) > 2:
        issues.append(
            Issue(
                "merge_birth_year",
                "warning",
                f"Năm sinh khác nhau: {keep.birth_y} và {remove.birth_y}.",
                ids,
            )
        )
    if keep.death_y and remove.death_y and keep.death_y != remove.death_y:
        issues.append(
            Issue(
                "merge_death_year",
                "warning",
                f"Năm mất khác nhau: {keep.death_y} và {remove.death_y}.",
                ids,
            )
        )
    if keep.in_clan != remove.in_clan:
        issues.append(
            Issue(
                "merge_in_clan",
                "info",
                "Một hồ sơ là người trong họ, một hồ sơ là dâu/rể. "
                "Hồ sơ giữ lại sẽ là người trong họ.",
                ids,
            )
        )
    return CheckResult(issues, [])
