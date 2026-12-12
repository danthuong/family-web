"""Gắn URL ảnh đại diện (ký ngắn hạn) vào kết quả trả về."""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Media, Person
from app.models.enums import MediaStatus
from app.schemas.person import PersonSummary
from app.services import r2


async def attach_avatars(
    db: AsyncSession, items: Sequence[PersonSummary], persons: Sequence[Person]
) -> None:
    if not r2.configured():
        return
    media_ids = {p.avatar_media_id for p in persons if p.avatar_media_id}
    if not media_ids:
        return
    rows = (
        await db.execute(
            select(Media).where(Media.id.in_(media_ids), Media.status == MediaStatus.APPROVED)
        )
    ).scalars()
    urls = {m.id: r2.presign_get(m.thumb_key or m.r2_key) for m in rows}
    by_person = {p.id: urls.get(p.avatar_media_id) for p in persons if p.avatar_media_id}
    for item in items:
        item.avatar_url = by_person.get(item.id)
