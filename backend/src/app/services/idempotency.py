"""Idempotency-Key cho các API tạo mới.

Trình duyệt gửi header `Idempotency-Key` (một UUID cho mỗi lần điền form). Lần đầu: giữ chỗ
khoá rồi xử lý, lưu kết quả. Gửi lại cùng khoá + cùng nội dung: trả lại đúng kết quả cũ, không
tạo thêm gì. Cùng khoá nhưng nội dung khác: báo lỗi. Đang xử lý dở: báo 409.
Nếu lần xử lý lỗi (vd. còn cảnh báo cần xác nhận) thì bỏ khoá để gửi lại được.
"""

import hashlib
import json
import uuid
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Annotated, Any

from fastapi import Header, HTTPException, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.models import IdempotencyKey

KEEP_FOR = timedelta(hours=24)

Key = Annotated[
    str | None,
    Header(alias="Idempotency-Key", pattern=r"^[A-Za-z0-9_-]{8,100}$"),
]


def _hash(scope: str, body: Any) -> str:
    raw = json.dumps(jsonable_encoder(body), sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(f"{scope}\n{raw}".encode()).hexdigest()


async def run[T: BaseModel](
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    key: str | None,
    scope: str,
    body: Any,
    status_code: int,
    handler: Callable[[], Awaitable[T]],
) -> T | JSONResponse:
    if key is None:
        return await handler()
    digest = _hash(scope, body)
    inserted = (
        await db.execute(
            insert(IdempotencyKey)
            .values(user_id=user_id, key=key, scope=scope, request_hash=digest)
            .on_conflict_do_nothing(index_elements=["user_id", "key"])
            .returning(IdempotencyKey.key)
        )
    ).scalar_one_or_none()
    await db.commit()

    if inserted is None:
        row = (
            await db.execute(
                select(IdempotencyKey).where(
                    IdempotencyKey.user_id == user_id, IdempotencyKey.key == key
                )
            )
        ).scalar_one()
        if row.scope != scope or row.request_hash != digest:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Yêu cầu trước đó có thể đã được gửi. Hãy tải lại trang và kiểm tra.",
            )
        if row.status_code is None:
            raise HTTPException(
                status.HTTP_409_CONFLICT, detail="Yêu cầu đang được xử lý, vui lòng đợi."
            )
        return JSONResponse(
            row.response, status_code=row.status_code, headers={"Idempotent-Replayed": "true"}
        )

    try:
        result = await handler()
    except BaseException:
        await db.rollback()
        await db.execute(
            delete(IdempotencyKey).where(
                IdempotencyKey.user_id == user_id, IdempotencyKey.key == key
            )
        )
        await db.commit()
        raise
    await db.execute(
        update(IdempotencyKey)
        .where(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key)
        .values(status_code=status_code, response=jsonable_encoder(result))
    )
    await db.commit()
    return result


async def cleanup(db: AsyncSession) -> None:
    await db.execute(delete(IdempotencyKey).where(IdempotencyKey.created_at < utcnow() - KEEP_FOR))
