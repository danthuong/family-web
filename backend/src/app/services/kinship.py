"""Quan hệ & cách xưng hô giữa hai người trong gia phả (theo cách gọi miền Bắc phổ biến).

Cách làm: tìm tổ tiên chung gần nhất (LCA) của A và B qua quan hệ cha mẹ – con.
- dA, dB: số đời từ A, B lên tới tổ tiên chung.
- Bên nội/ngoại: theo người cha/mẹ đầu tiên trên đường từ A đi lên.
- Vai vế (anh/em, bác/chú): theo thứ bậc của hai người con của tổ tiên chung ở hai nhánh —
  "con nhà bác là anh chị dù ít tuổi hơn".
Nếu không cùng huyết thống thì thử qua một lần hôn nhân (dâu/rể, họ hàng bên vợ/chồng).
"""

import re
import uuid
from dataclasses import dataclass, field
from typing import Protocol

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ParentChild, Person, Union

MAX_DEPTH = 80


class P(Protocol):
    id: uuid.UUID
    full_name: str
    birth_order: int | None
    birth_y: int | None

    @property
    def gender(self) -> object: ...


def _male(p: P) -> bool:
    return str(getattr(p.gender, "value", p.gender)) == "male"


def _female(p: P) -> bool:
    return str(getattr(p.gender, "value", p.gender)) == "female"


def senior(x: P, y: P) -> bool | None:
    """x lớn hơn (vai trên) y? None nếu không đủ thông tin."""
    if x.birth_order and y.birth_order and x.birth_order != y.birth_order:
        return x.birth_order < y.birth_order
    if x.birth_y and y.birth_y and x.birth_y != y.birth_y:
        return x.birth_y < y.birth_y
    return None


def _side(p: P) -> str:
    """Bên nội/ngoại theo cha/mẹ trên đường đi lên; chưa rõ giới tính → "nội/ngoại"."""
    return "nội" if _male(p) else "ngoại" if _female(p) else "nội/ngoại"


def _gendered(p: P, male: str, female: str, unknown: str) -> str:
    return male if _male(p) else female if _female(p) else unknown


def _junior_uncle(b: P, peer: P) -> str:
    """B là em của `peer` (bố/mẹ hoặc ông/bà của A)."""
    if _male(peer):
        return _gendered(b, "chú", "cô", "chú/cô")
    if _female(peer):
        return _gendered(b, "cậu", "dì", "cậu/dì")
    return "chú/cô/cậu/dì"


def blood_term(path_a: list[P], path_b: list[P]) -> str:
    """A gọi/coi B là gì. path_a = [A, ..., LCA], path_b = [B, ..., LCA]."""
    b = path_b[0]
    da, db = len(path_a) - 1, len(path_b) - 1
    if da == 0 and db == 0:
        return "chính mình"

    if da == 0:  # B là hậu duệ của A
        if db == 1:
            return _gendered(b, "con trai", "con gái", "con")
        side = _side(path_b[db - 1])
        names = {2: f"cháu {side}", 3: "chắt", 4: "chút", 5: "chít"}
        return names.get(db, f"hậu duệ đời thứ {db}")

    side = _side(path_a[1])
    if db == 0:  # B là tổ tiên của A
        if da == 1:
            return _gendered(b, "bố", "mẹ", "bố/mẹ")
        if da == 2:
            return _gendered(b, f"ông {side}", f"bà {side}", f"ông/bà {side}")
        if da == 3:
            return _gendered(b, f"cụ ông (bên {side})", f"cụ bà (bên {side})", f"cụ (bên {side})")
        if da == 4:
            return _gendered(b, "kỵ ông", "kỵ bà", "kỵ")
        return f"tổ tiên đời thứ {da} (tính từ mình)"

    # Hai nhánh: so thứ bậc hai người con của tổ tiên chung.
    branch_b, branch_a = path_b[db - 1], path_a[da - 1]
    b_senior = senior(branch_b, branch_a)
    cousin = " họ" if da >= 2 and db >= 2 else ""

    if da == db:  # cùng thế hệ: anh chị em (ruột / họ)
        if b_senior is None:
            return _gendered(b, "anh hoặc em trai", "chị hoặc em gái", "anh chị em") + cousin
        if b_senior:
            return _gendered(b, "anh trai", "chị gái", "anh/chị") + cousin
        return _gendered(b, "em trai", "em gái", "em") + cousin

    if da > db:  # B ở thế hệ trên, khác nhánh
        g = da - db
        # Người ngang hàng với B trên đường của A (bố/mẹ khi g=1, ông/bà khi g=2):
        # anh chị của họ là "bác"; em của bố là chú/cô, em của mẹ là cậu/dì.
        peer = path_a[g]
        if b_senior is None:
            rank = "bác hoặc " + _junior_uncle(b, peer)
        else:
            rank = "bác" if b_senior else _junior_uncle(b, peer)
        if g == 1:
            return rank + cousin + (" (chưa rõ thứ bậc)" if b_senior is None else "")
        if g == 2:
            title = _gendered(b, "ông", "bà", "ông/bà")
            return f"{title} {rank}{cousin} (bên {side})"
        if g == 3:
            return "cụ" + (cousin or " (anh chị em của cụ)")
        return f"bậc trên {g} đời" + cousin

    g = db - da  # B ở thế hệ dưới, khác nhánh
    if g == 1:
        return "cháu" + (cousin or "")
    if g == 2:
        return "cháu" + (cousin or "") + " (gọi mình bằng ông/bà)"
    if g == 3:
        return "chắt" + cousin
    return f"hậu duệ dưới {g} đời" + cousin


# Vợ/chồng của người có quan hệ huyết thống với A → dâu/rể.
_IN_LAW = {
    "con trai": "con dâu",
    "con gái": "con rể",
    "anh trai": "chị dâu",
    "em trai": "em dâu",
    "chị gái": "anh rể",
    "em gái": "em rể",
    "chú": "thím",
    "cô": "chú (dượng)",
    "cậu": "mợ",
    "dì": "chú (dượng)",
    "bố": "mẹ (kế)",
    "mẹ": "bố (dượng)",
}


def spouse_of_relative(term_r: str, b: P) -> str:
    """B là vợ/chồng của người mà A gọi là `term_r`."""
    cousin = " họ" if " họ" in term_r else ""
    base = re.sub(r"\s*\(.*?\)", "", term_r).replace(" họ", "").strip()
    if base in _IN_LAW:
        return _IN_LAW[base] + cousin
    if base == "bác":
        return _gendered(b, "bác trai", "bác gái", "bác") + cousin
    if base.startswith("cháu"):
        return base + _gendered(b, " rể", " dâu", " (dâu/rể)") + cousin
    if base.startswith(("ông", "bà")):
        rest = base.split(" ", 1)[1] if " " in base else ""
        if rest in _IN_LAW:  # vợ ông chú = bà thím, chồng bà cô = ông chú (dượng)
            return f"{_gendered(b, 'ông', 'bà', 'ông/bà')} {_IN_LAW[rest]}" + cousin
        return f"{_gendered(b, 'ông', 'bà', 'ông/bà')} {rest}".strip() + cousin
    return f"{_gendered(b, 'chồng', 'vợ', 'vợ/chồng')} của {term_r}"


_SPOUSE_SIDE = {
    "bố": "bố",
    "mẹ": "mẹ",
    "anh trai": "anh",
    "chị gái": "chị",
    "em trai": "em",
    "em gái": "em",
}


def relative_of_spouse(term_s: str, a: P) -> str:
    """B là người mà vợ/chồng của A gọi là `term_s` → "bố vợ", "anh chồng", "chú bên vợ"..."""
    side = _gendered(a, "vợ", "chồng", "vợ/chồng")
    if term_s in _SPOUSE_SIDE:
        return f"{_SPOUSE_SIDE[term_s]} {side}"
    return f"{term_s} bên {side}"


def address(term: str) -> str:
    """Từ dùng để gọi: "anh trai họ" → "anh", "ông nội" → "ông", "con dâu" → "con"."""
    t = re.sub(r"\s*\(.*?\)", "", term)
    t = re.sub(r"\b(trai|gái|nội|ngoại|họ|ruột|kế|dâu|rể|vợ|chồng)\b", "", t)
    t = " ".join(t.split())
    if t.startswith("cụ ông") or t.startswith("cụ bà"):
        return "cụ"
    return t.split(" hoặc ")[0] or term


# ---------- Truy vấn ----------


@dataclass
class Found:
    kind: str  # self | blood | spouse | spouse_of_relative | relative_of_spouse
    path: list[Person]  # chuỗi người từ A tới B
    links: list[str]  # quan hệ giữa hai người liên tiếp: "cha/mẹ", "con", "vợ/chồng"
    a_to_b: str  # B là gì của A
    b_to_a: str  # A là gì của B
    extra: dict[str, str] = field(default_factory=dict)


async def _ancestors(db: AsyncSession, start: Person) -> dict[uuid.UUID, list[Person]]:
    """Mọi tổ tiên (kể cả chính mình) → đường đi ngắn nhất [start, ..., tổ tiên]."""
    paths: dict[uuid.UUID, list[Person]] = {start.id: [start]}
    frontier = [start]
    for _ in range(MAX_DEPTH):
        if not frontier:
            break
        rows = await db.execute(
            select(ParentChild.child_id, Person)
            .join(Person, Person.id == ParentChild.parent_id)
            .where(ParentChild.child_id.in_([p.id for p in frontier]), Person.deleted_at.is_(None))
        )
        nxt = []
        for child_id, parent in rows.all():
            if parent.id in paths:
                continue
            paths[parent.id] = [*paths[child_id], parent]
            nxt.append(parent)
        frontier = nxt
    return paths


async def _spouses(db: AsyncSession, person_id: uuid.UUID) -> list[Person]:
    rows = await db.execute(
        select(Union).where(or_(Union.partner_a_id == person_id, Union.partner_b_id == person_id))
    )
    ids = [
        u.partner_b_id if u.partner_a_id == person_id else u.partner_a_id for u in rows.scalars()
    ]
    if not ids:
        return []
    found = await db.execute(select(Person).where(Person.id.in_(ids), Person.deleted_at.is_(None)))
    return list(found.scalars())


def _join(path_a: list[Person], path_b: list[Person]) -> tuple[list[Person], list[str]]:
    chain = path_a + list(reversed(path_b[:-1]))
    links = ["con của"] * (len(path_a) - 1) + ["cha/mẹ của"] * (len(path_b) - 1)
    return chain, links


async def _blood(
    db: AsyncSession, a: Person, b: Person, cache: dict[uuid.UUID, dict]
) -> tuple[list[Person], list[Person]] | None:
    if a.id not in cache:
        cache[a.id] = await _ancestors(db, a)
    if b.id not in cache:
        cache[b.id] = await _ancestors(db, b)
    anc_a, anc_b = cache[a.id], cache[b.id]
    common = set(anc_a) & set(anc_b)
    if not common:
        return None
    lca = min(common, key=lambda x: (len(anc_a[x]) + len(anc_b[x]), len(anc_a[x])))
    return anc_a[lca], anc_b[lca]


async def relate(db: AsyncSession, a: Person, b: Person) -> Found | None:
    if a.id == b.id:
        return Found("self", [a], [], "chính mình", "chính mình")
    cache: dict[uuid.UUID, dict] = {}

    best = await _blood(db, a, b, cache)
    if best:
        pa, pb = best
        chain, links = _join(pa, pb)
        return Found("blood", chain, links, blood_term(pa, pb), blood_term(pb, pa))

    spouses_a = await _spouses(db, a.id)
    if any(s.id == b.id for s in spouses_a):
        return Found(
            "spouse",
            [a, b],
            ["vợ/chồng của"],
            _gendered(b, "chồng", "vợ", "vợ/chồng"),
            _gendered(a, "chồng", "vợ", "vợ/chồng"),
        )

    candidates: list[Found] = []
    # B là vợ/chồng của một người cùng huyết thống với A (dâu, rể...)
    for r in await _spouses(db, b.id):
        hit = await _blood(db, a, r, cache)
        if hit:
            pa, pr = hit
            chain, links = _join(pa, pr)
            term_r = blood_term(pa, pr)
            a_to_b = spouse_of_relative(term_r, b)
            b_to_a = relative_of_spouse(blood_term(pr, pa), b)
            candidates.append(
                Found(
                    "spouse_of_relative",
                    [*chain, b],
                    [*links, "vợ/chồng của"],
                    a_to_b,
                    b_to_a,
                    {"via": r.full_name, "via_term": term_r},
                )
            )
    # B có huyết thống với vợ/chồng của A (bố vợ, anh chồng...)
    for s in spouses_a:
        hit = await _blood(db, s, b, cache)
        if hit:
            ps, pb = hit
            chain, links = _join(ps, pb)
            term_s = blood_term(ps, pb)
            candidates.append(
                Found(
                    "relative_of_spouse",
                    [a, *chain],
                    ["vợ/chồng của", *links],
                    relative_of_spouse(term_s, a),
                    spouse_of_relative(blood_term(pb, ps), a),
                    {"via": s.full_name, "via_term": term_s},
                )
            )
    if not candidates:
        return None
    return min(candidates, key=lambda f: len(f.path))


def notes(found: Found) -> list[str]:
    """Ghi chú khi kết quả dựa trên thông tin còn thiếu."""
    out: list[str] = []
    gaps = [p for p in found.path[1:-1] if getattr(p, "is_placeholder", False)]
    if gaps:
        out.append(
            f"Tính qua {len(gaps)} người chưa rõ tên (đời ở giữa chưa có thông tin) — "
            "số đời vẫn đúng."
        )
    if "nội/ngoại" in found.a_to_b + found.b_to_a:
        out.append("Chưa rõ bên nội hay bên ngoại vì chưa biết giới tính người ở giữa.")
    if "chưa rõ thứ bậc" in found.a_to_b + found.b_to_a or " hoặc " in found.a_to_b:
        out.append(
            "Chưa rõ ai vai trên: cần thứ tự con hoặc năm sinh của hai người con ở chỗ "
            "hai nhánh tách ra."
        )
    return out


async def in_main_tree(db: AsyncSession, p: Person, founder: uuid.UUID | None) -> bool:
    """Người này (hoặc vợ/chồng) có nối lên tới Thủy tổ không."""
    if founder is None:
        return True
    if founder in await _ancestors(db, p):
        return True
    for s in await _spouses(db, p.id):
        if founder in await _ancestors(db, s):
            return True
    return False
