"""Worker xử lý bảng `jobs` (gửi email, dọn dẹp...).

    uv run python -m app.worker

Chạy được nhiều worker song song: mỗi job được khoá bằng FOR UPDATE SKIP LOCKED.
"""

import asyncio
import logging
from datetime import timedelta

from sqlalchemy import Text, and_, cast, delete, exists, or_, select

from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import AuthToken, ChangeRequest, Job, Media, RateLimitBucket, UserSession
from app.models.enums import MediaStatus, RequestStatus
from app.services import email, idempotency, storage

log = logging.getLogger("worker")

MAX_ATTEMPTS = 5
POLL_SECONDS = 2
CLEANUP_EVERY = timedelta(hours=1)


async def handle(job: Job) -> None:
    if job.kind == "send_email":
        p = job.payload
        await email.send(p["to"], p["template"], p["context"])
    else:
        raise ValueError(f"unknown job kind: {job.kind}")


async def run_one() -> bool:
    """Lấy và xử lý một job đến hạn. Trả về False nếu không còn job."""
    async with SessionLocal() as db:
        job = (
            await db.execute(
                select(Job)
                .where(Job.done_at.is_(None), Job.run_at <= utcnow(), Job.attempts < MAX_ATTEMPTS)
                .order_by(Job.run_at)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
        ).scalar_one_or_none()
        if job is None:
            return False
        job.attempts += 1
        try:
            await handle(job)
        except Exception as exc:  # noqa: BLE001 — ghi lỗi và thử lại sau
            log.exception("job %s failed", job.id)
            job.error = repr(exc)[:2000]
            job.run_at = utcnow() + timedelta(minutes=2**job.attempts)
        else:
            job.done_at = utcnow()
            job.error = None
            # Xoá nội dung (có thể chứa token trong link email) sau khi đã gửi.
            job.payload = {"redacted": True, "template": job.payload.get("template")}
        await db.commit()
        return True


async def cleanup() -> None:
    now = utcnow()
    async with SessionLocal() as db:
        await db.execute(delete(UserSession).where(UserSession.expires_at < now))
        await db.execute(delete(AuthToken).where(AuthToken.expires_at < now - timedelta(days=7)))
        await db.execute(
            delete(RateLimitBucket).where(RateLimitBucket.window_start < now - timedelta(days=1))
        )
        await db.execute(
            delete(Job).where(Job.done_at.is_not(None), Job.done_at < now - timedelta(days=30))
        )
        await idempotency.cleanup(db)
        await db.commit()
    await cleanup_media()


async def cleanup_media(limit: int = 500) -> int:
    """Xoá file: tải lên dở (>1 ngày), bị từ chối/gỡ (tạo >7 ngày),
    chưa được dùng vào đề xuất nào (>30 ngày)."""
    now = utcnow()
    async with SessionLocal() as db:
        stale = or_(
            and_(
                Media.status == MediaStatus.QUARANTINE, Media.created_at < now - timedelta(days=1)
            ),
            and_(Media.status == MediaStatus.REJECTED, Media.created_at < now - timedelta(days=7)),
            and_(
                Media.status == MediaStatus.PENDING,
                Media.created_at < now - timedelta(days=30),
                ~exists().where(
                    ChangeRequest.status == RequestStatus.PENDING,
                    ChangeRequest.payload.cast(Text).contains(cast(Media.id, Text)),
                ),
            ),
        )
        rows = list((await db.execute(select(Media).where(stale).limit(limit))).scalars())
        for m in rows:
            try:
                await storage.delete(m.r2_key, m.thumb_key)
            except Exception:  # noqa: BLE001 — để lần sau thử lại
                log.exception("delete media %s failed", m.id)
                continue
            await db.delete(m)
        await db.commit()
        if rows:
            log.info("cleaned %d media", len(rows))
        return len(rows)


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    log.info("worker started")
    last_cleanup = utcnow() - CLEANUP_EVERY
    while True:
        if utcnow() - last_cleanup >= CLEANUP_EVERY:
            await cleanup()
            last_cleanup = utcnow()
        if not await run_one():
            await asyncio.sleep(POLL_SECONDS)


if __name__ == "__main__":
    asyncio.run(main())
