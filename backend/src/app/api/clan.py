from fastapi import APIRouter
from pydantic import BaseModel

from app.api.deps import DB
from app.models import ClanSettings

router = APIRouter(prefix="/clan", tags=["clan"])


class ClanOut(BaseModel):
    name: str | None
    intro_md: str | None
    ancestral_hall_address: str | None


@router.get("")
async def get_clan(db: DB) -> ClanOut:
    clan = await db.get(ClanSettings, 1)
    if clan is None:
        return ClanOut(name=None, intro_md=None, ancestral_hall_address=None)
    return ClanOut(
        name=clan.name, intro_md=clan.intro_md, ancestral_hall_address=clan.ancestral_hall_address
    )
