import uuid

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from app.api.deps import DB
from app.models import ClanSettings, Person
from app.services import people

router = APIRouter(prefix="/clan", tags=["clan"])


class ClanOut(BaseModel):
    name: str | None
    intro_md: str | None
    ancestral_hall_address: str | None
    founder_id: uuid.UUID | None
    person_count: int
    living_count: int
    generation_count: int


async def clan_out(db: DB) -> ClanOut:
    clan = await db.get(ClanSettings, 1)
    stats = (
        await db.execute(
            people.alive(
                select(
                    func.count(),
                    func.count().filter(Person.is_living.is_(True)),
                    func.max(Person.generation),
                )
            ).select_from(Person)
        )
    ).one()
    return ClanOut(
        name=clan.name if clan else None,
        intro_md=clan.intro_md if clan else None,
        ancestral_hall_address=clan.ancestral_hall_address if clan else None,
        founder_id=await people.founder_id(db),
        person_count=stats[0],
        living_count=stats[1],
        generation_count=stats[2] or 0,
    )


@router.get("")
async def get_clan(db: DB) -> ClanOut:
    return await clan_out(db)
