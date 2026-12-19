"""Quan hệ & xưng hô giữa hai người."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.api.deps import DB, read_quota
from app.schemas.person import PersonSummary
from app.services import kinship, people
from app.services.media_urls import attach_avatars

router = APIRouter(tags=["people"], dependencies=[Depends(read_quota)])


class RelationshipOut(BaseModel):
    found: bool
    kind: str | None = None
    a: PersonSummary
    b: PersonSummary
    path: list[PersonSummary] = []
    links: list[str] = []
    a_to_b: str | None = None  # B là … của A
    b_to_a: str | None = None  # A là … của B
    a_calls_b: str | None = None  # A gọi B là …
    b_calls_a: str | None = None
    via: str | None = None  # đi qua vợ/chồng nào
    notes: list[str] = []  # tính qua người chưa rõ tên, chưa rõ thứ bậc, nhánh chưa nối...


@router.get("/relationship")
async def relationship(a: uuid.UUID, b: uuid.UUID, db: DB) -> RelationshipOut:
    pa, pb = await people.get_person(db, a), await people.get_person(db, b)
    if pa is None or pb is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")
    found = await kinship.relate(db, pa, pb)
    sa, sb = people.summary(pa), people.summary(pb)
    if found is None:
        await attach_avatars(db, [sa, sb], [pa, pb])
        founder = await people.founder_id(db)
        loose = [p.full_name for p in (pa, pb) if not await kinship.in_main_tree(db, p, founder)]
        notes = (
            [
                f"{' và '.join(loose)} thuộc nhánh chưa nối vào cây chính nên chưa xác định "
                "được quan hệ. Ban quản trị sẽ nối nhánh khi đủ thông tin."
            ]
            if loose
            else []
        )
        return RelationshipOut(found=False, a=sa, b=sb, notes=notes)
    chain = [people.summary(p) for p in found.path]
    await attach_avatars(db, [sa, sb, *chain], [pa, pb, *found.path])
    return RelationshipOut(
        found=True,
        kind=found.kind,
        a=sa,
        b=sb,
        path=chain,
        links=found.links,
        a_to_b=found.a_to_b,
        b_to_a=found.b_to_a,
        a_calls_b=kinship.address(found.a_to_b),
        b_calls_a=kinship.address(found.b_to_a),
        via=found.extra.get("via"),
        notes=kinship.notes(found),
    )
