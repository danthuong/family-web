from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.models import Job


def enqueue(
    db: AsyncSession, kind: str, payload: dict[str, Any], run_at: datetime | None = None
) -> None:
    """Thêm việc nền trong cùng transaction: chỉ chạy nếu thay đổi chính được commit."""
    db.add(Job(kind=kind, payload=payload, run_at=run_at or utcnow()))


def enqueue_email(db: AsyncSession, to: str, template: str, **context: Any) -> None:
    enqueue(db, "send_email", {"to": to, "template": template, "context": context})
