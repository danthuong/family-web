"""Worker xử lý bảng `jobs` (gửi email, thông báo đẩy, xử lý ảnh tải lên) và dọn dẹp định kỳ.

    uv run python -m app.worker

Hai làn chạy song song: ảnh (nặng, `MEDIA_CONCURRENCY` ảnh cùng lúc) và các việc còn lại,
để một loạt ảnh không làm chậm email đặt lại mật khẩu.

Nhận job = tăng số lần thử và đặt hạn `LEASE` rồi commit NGAY, xong mới làm. Worker chết giữa chừng
(kể cả vì hết RAM) thì job tự tới lượt lại sau khi hết hạn, và số lần thử vẫn được tính nên một file
"độc" không làm worker chết lặp mãi. Hệ quả: job có thể chạy hơn một lần, nên phải chạy lại được.
"""

import asyncio
import logging
import signal
import uuid
from datetime import timedelta
from typing import Literal

from sqlalchemy import Text, and_, cast, delete, exists, or_, select, update

from app.core.config import get_settings
from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import AuthToken, ChangeRequest, Job, Media, RateLimitBucket, UserSession
from app.models.enums import MediaStatus, RequestStatus
from app.services import email, idempotency, media_jobs, push, storage

log = logging.getLogger("worker")

Lane = Literal["media", "general"]

MAX_ATTEMPTS = 5
LEASE = timedelta(minutes=5)
# Có người đang ngồi chờ ảnh hiện ra → hỏi thường xuyên hơn.
POLL_SECONDS: dict[Lane, float] = {"media": 0.4, "general": 2}
CLEANUP_EVERY = timedelta(hours=1)


def retry_delay(kind: str, attempts: int) -> timedelta:
    if kind == media_jobs.JOB_KIND:
        return timedelta(seconds=5 * 3 ** (attempts - 1))  # 5s, 15s, 45s, 135s
    return timedelta(minutes=2**attempts)


async def handle(job: Job) -> None:
    if job.kind == "send_email":
        p = job.payload
        await email.send(p["to"], p["template"], p["context"])
    elif job.kind == media_jobs.JOB_KIND:
        await media_jobs.process_upload(uuid.UUID(job.payload["media_id"]))
    elif job.kind == push.JOB_KIND:
        await push.send_batch(job.payload)
    else:
        raise ValueError(f"unknown job kind: {job.kind}")


async def _claim(lane: Lane | None) -> Job | None:
    async with SessionLocal() as db:
        stmt = select(Job).where(
            Job.done_at.is_(None), Job.run_at <= utcnow(), Job.attempts < MAX_ATTEMPTS
        )
        if lane == "media":
            stmt = stmt.where(Job.kind == media_jobs.JOB_KIND)
        elif lane == "general":
            stmt = stmt.where(Job.kind != media_jobs.JOB_KIND)
        job = (
            await db.execute(stmt.order_by(Job.run_at).limit(1).with_for_update(skip_locked=True))
        ).scalar_one_or_none()
        if job is None:
            return None
        now = utcnow()
        job.attempts += 1
        job.locked_at = now
        job.run_at = now + LEASE
        await db.commit()
        return job


async def _finish(job: Job, error: str | None) -> None:
    values: dict[str, object]
    if error is None:
        # Xoá nội dung (có thể chứa token trong link email) sau khi đã làm xong.
        redacted = {"redacted": True, "template": job.payload.get("template")}
        values = {"done_at": utcnow(), "error": None, "locked_at": None, "payload": redacted}
    else:
        run_at = utcnow() + retry_delay(job.kind, job.attempts)
        values = {"error": error[:2000], "locked_at": None, "run_at": run_at}
    async with SessionLocal() as db:
        # attempts khớp = lượt này vẫn là lượt mới nhất (chưa bị nhận lại vì quá hạn).
        await db.execute(
            update(Job).where(Job.id == job.id, Job.attempts == job.attempts).values(**values)
        )
        await db.commit()


async def run_one(lane: Lane | None = None) -> bool:
    """Lấy và xử lý một job đến hạn. Trả về False nếu không còn job."""
    job = await _claim(lane)
    if job is None:
        return False
    error = None
    try:
        await handle(job)
    except Exception as exc:  # noqa: BLE001 — ghi lỗi và thử lại sau
        log.exception("job %s (%s) failed, attempt %s", job.id, job.kind, job.attempts)
        # Chỉ ghi loại lỗi + thông báo, không ghi payload.
        error = repr(exc)
        if job.kind == media_jobs.JOB_KIND and job.attempts >= MAX_ATTEMPTS:
            await media_jobs.give_up(uuid.UUID(job.payload["media_id"]))
    await _finish(job, error)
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
    await _give_up_dead_uploads()
    await cleanup_media()


async def cleanup_media(limit: int = 500) -> int:
    """Xoá file: tải lên/xử lý dở (>1 ngày), bị từ chối/gỡ (tạo >7 ngày),
    chưa được dùng vào đề xuất nào (>30 ngày)."""
    now = utcnow()
    async with SessionLocal() as db:
        stale = or_(
            and_(
                Media.status.in_((MediaStatus.QUARANTINE, MediaStatus.PROCESSING)),
                Media.created_at < now - timedelta(days=1),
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


async def _give_up_dead_uploads() -> None:
    """Worker chết ngay ở lần thử cuối thì run_one không kịp báo: đánh dấu file thất bại ở đây."""
    async with SessionLocal() as db:
        dead = (
            await db.execute(
                select(Job.payload).where(
                    Job.kind == media_jobs.JOB_KIND,
                    Job.done_at.is_(None),
                    Job.attempts >= MAX_ATTEMPTS,
                    Job.run_at < utcnow(),
                )
            )
        ).scalars()
        ids = [uuid.UUID(p["media_id"]) for p in dead]
    for media_id in ids:
        await media_jobs.give_up(media_id)


async def _pause(stop: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(stop.wait(), seconds)
    except TimeoutError:
        pass


async def _run_lane(lane: Lane, stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            busy = await run_one(lane)
        except Exception:  # noqa: BLE001 — vd. database khởi động lại: chờ rồi chạy tiếp
            log.exception("lane %s failed", lane)
            await _pause(stop, 5)
            continue
        if not busy:
            await _pause(stop, POLL_SECONDS[lane])


async def _run_cleanup(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await cleanup()
        except Exception:  # noqa: BLE001 — lần sau dọn tiếp
            log.exception("cleanup failed")
        await _pause(stop, CLEANUP_EVERY.total_seconds())


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    concurrency = get_settings().media_concurrency
    # Khi deploy: ngừng nhận job mới, làm nốt job đang dở rồi mới thoát.
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    log.info("worker started (media x%s)", concurrency)
    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(_run_lane("general", stop))
        for _ in range(concurrency):
            tasks.create_task(_run_lane("media", stop))
        tasks.create_task(_run_cleanup(stop))
    log.info("worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
