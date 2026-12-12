import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


def audit(
    db: AsyncSession,
    *,
    action: str,
    entity: str,
    entity_id: uuid.UUID | str | None = None,
    actor_id: uuid.UUID | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    ip: str | None = None,
    request_id: uuid.UUID | None = None,
) -> None:
    """Ghi một dòng nhật ký vào cùng transaction với thay đổi (commit cùng lúc)."""
    db.add(
        AuditLog(
            actor_id=actor_id,
            action=action,
            entity=entity,
            entity_id=str(entity_id) if entity_id else None,
            before=before,
            after=after,
            ip=ip,
            request_id=request_id,
        )
    )
