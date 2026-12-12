"""Gắn URL ảnh đại diện vào kết quả trả về.

URL là đường dẫn ổn định trên backend (/api/media/{id}/thumb); backend kiểm tra quyền rồi mới
chuyển hướng tới URL ký ngắn hạn của kho ảnh.
"""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Media, Person
from app.models.enums import MediaStatus
from app.schemas.person import PersonSummary
from app.services.media import thumb_url


async def attach_avatars(
    db: AsyncSession, items: Sequence[PersonSummary], persons: Sequence[Person]
) -> None:
    media_ids = {p.avatar_media_id for p in persons if p.avatar_media_id}
    if not media_ids:
        return
    ok = set(
        (
            await db.execute(
                select(Media.id).where(
                    Media.id.in_(media_ids), Media.status == MediaStatus.APPROVED
                )
            )
        ).scalars()
    )
    by_person = {p.id: p.avatar_media_id for p in persons if p.avatar_media_id in ok}
    for item in items:
        mid = by_person.get(item.id)
        item.avatar_url = thumb_url(mid) if mid else None
