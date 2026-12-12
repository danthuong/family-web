"""Lịch: ngày âm hôm nay, lịch giỗ sắp tới."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import DB
from app.schemas.events import MemorialOut, MemorialPage, TodayOut
from app.services import events, lunar, people
from app.services.media_urls import attach_avatars

router = APIRouter(tags=["events"])


@router.get("/calendar/today")
async def calendar_today() -> TodayOut:
    today = events.today_vn()
    lu = lunar.to_lunar(today)
    return TodayOut(
        solar=today,
        lunar_day=lu.day,
        lunar_month=lu.month,
        lunar_year=lu.year,
        leap=lu.leap,
        year_name=lu.year_name,
    )


@router.get("/events/memorials")
async def memorials(
    db: DB,
    days: Annotated[int, Query(ge=0, le=400)] = 365,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> MemorialPage:
    """Ngày giỗ trong `days` ngày tới, gần nhất trước."""
    rows = await events.upcoming(db, days=days)
    page = rows[offset : offset + limit]
    summaries = [people.summary(u.person) for u in page]
    await attach_avatars(db, summaries, [u.person for u in page])
    await people.attach_context(db, summaries, [u.person for u in page])
    return MemorialPage(
        items=[
            MemorialOut(
                person=s,
                lunar_day=u.memorial.day,
                lunar_month=u.memorial.month,
                derived=u.memorial.derived,
                date=u.date,
                days_until=u.days_until,
                year_name=lunar.can_chi(u.lunar_year),
                anniversary=u.anniversary,
            )
            for s, u in zip(summaries, page, strict=True)
        ],
        total=len(rows),
    )
