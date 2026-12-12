from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

_UPSERT = text(
    """
    INSERT INTO rate_limit_buckets (key, window_start, count)
    VALUES (:key, now(), 1)
    ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limit_buckets.window_start < now() - make_interval(secs => :window)
                     THEN 1 ELSE rate_limit_buckets.count + 1 END,
        window_start = CASE
            WHEN rate_limit_buckets.window_start < now() - make_interval(secs => :window)
            THEN now() ELSE rate_limit_buckets.window_start END
    RETURNING count
    """
)


async def count_hit(db: AsyncSession, key: str, *, window_seconds: int) -> int:
    """Tăng bộ đếm và trả về số lần trong cửa sổ hiện tại. Commit ngay để luôn được ghi nhận."""
    count = (await db.execute(_UPSERT, {"key": key[:200], "window": window_seconds})).scalar_one()
    await db.commit()
    return int(count)


async def hit(db: AsyncSession, key: str, *, limit: int, window_seconds: int) -> bool:
    """Tăng bộ đếm; trả về False nếu đã vượt giới hạn."""
    return await count_hit(db, key, window_seconds=window_seconds) <= limit


async def enforce(db: AsyncSession, key: str, *, limit: int, window_seconds: int) -> None:
    if not await hit(db, key, limit=limit, window_seconds=window_seconds):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
            headers={"Retry-After": str(window_seconds)},
        )
