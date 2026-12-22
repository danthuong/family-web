"""Xử lý file vừa tải lên. Chạy trong worker (job `process_media`), không chạy trong API:
giải nén một ảnh lớn tốn hàng trăm MB RAM và cả giây CPU.

Chạy lại bao nhiêu lần cũng cho cùng kết quả (khoá file cố định theo id), nên worker chết giữa chừng
thì job được nhận lại mà không tạo file thừa.
"""

import asyncio
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import SessionLocal
from app.models import Media
from app.models.enums import MediaStatus
from app.services import media as svc
from app.services import storage
from app.services.jobs import enqueue

JOB_KIND = "process_media"
GAVE_UP = "Máy chủ chưa xử lý được file này. Hãy thử tải lại sau ít phút."


def enqueue_processing(db: AsyncSession, media_id: uuid.UUID) -> None:
    enqueue(db, JOB_KIND, {"media_id": str(media_id)})


async def process_upload(media_id: uuid.UUID) -> None:
    async with SessionLocal() as db:
        media = await db.get(Media, media_id)
    if media is None:
        return
    raw_key = svc.raw_key(media_id)
    if media.status != MediaStatus.PROCESSING:
        # Lần trước đã lưu xong nhưng chết trước khi xoá file thô.
        await storage.delete(raw_key)
        return

    # Không giữ kết nối database trong lúc tải và xử lý.
    try:
        data = await storage.get_bytes(raw_key, svc.max_upload_bytes())
        result = await asyncio.to_thread(svc.process, media_id, media.mime, data)
    except (svc.InvalidFile, ValueError) as exc:
        await _reject(media_id, str(exc) if isinstance(exc, svc.InvalidFile) else svc.BAD_FILE)
        return
    del data

    await storage.put_bytes(result.full_key, result.full_bytes, result.full_type)
    if result.thumb_key and result.thumb_bytes:
        await storage.put_bytes(result.thumb_key, result.thumb_bytes, "image/webp")

    async with SessionLocal() as db:
        current = await db.get(Media, media_id, with_for_update=True)
        if current is None or current.status == MediaStatus.REJECTED:
            await storage.delete(result.full_key, result.thumb_key, raw_key)
            return
        if current.status == MediaStatus.PROCESSING:
            current.r2_key = result.full_key
            current.thumb_key = result.thumb_key
            current.mime = result.full_type
            current.size = len(result.full_bytes)
            current.width, current.height = result.width, result.height
            current.content_hash = result.content_hash
            current.status = MediaStatus.PENDING
            await db.commit()
    await storage.delete(raw_key)


async def give_up(media_id: uuid.UUID) -> None:
    """Đã thử hết số lần (kho file hỏng, hết RAM…): báo cho người tải lên thay vì để họ chờ mãi."""
    await _reject(media_id, GAVE_UP)


async def _reject(media_id: uuid.UUID, reason: str) -> None:
    async with SessionLocal() as db:
        media = await db.get(Media, media_id, with_for_update=True)
        if media is None or media.status != MediaStatus.PROCESSING:
            return
        media.status = MediaStatus.REJECTED
        media.process_error = reason[:300]
        await db.commit()
    await storage.delete(svc.raw_key(media_id))
