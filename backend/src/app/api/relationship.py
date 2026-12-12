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


@router.get("/relationship")
async def relationship(a: uuid.UUID, b: uuid.UUID, db: DB) -> RelationshipOut:
    pa, pb = await people.get_person(db, a), await people.get_person(db, b)
    if pa is None or pb is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy hồ sơ.")
    found = await kinship.relate(db, pa, pb)
    sa, sb = people.summary(pa), people.summary(pb)
    if found is None:
        await attach_avatars(db, [sa, sb], [pa, pb])
        return RelationshipOut(found=False, a=sa, b=sb)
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
    )
