"""Vòng đời đề xuất: gửi → (kiểm tra) → duyệt / từ chối / rút lại."""

import uuid
from typing import Any

from fastapi import HTTPException, status
from pydantic import ValidationError
from sqlalchemy import cast, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utcnow
from app.models import ChangeRequest, Notification, Person, User
from app.models.enums import RequestKind, RequestStatus, UserRole
from app.schemas.media import MediaUploadPayload
from app.schemas.person import (
    AccountLinkPayload,
    PersonCreatePayload,
    PersonDeletePayload,
    PersonMergePayload,
    PersonUpdatePayload,
    RelationPayload,
)
from app.schemas.post import PostCreatePayload
from app.services import integrity, people
from app.services import media as media_svc
from app.services.apply import ApplyError, apply_request
from app.services.audit import audit
from app.services.jobs import enqueue_email
from app.services.notify import notify_admins

PAYLOAD_MODELS = {
    RequestKind.POST_CREATE: PostCreatePayload,
    RequestKind.MEDIA_UPLOAD: MediaUploadPayload,
    RequestKind.PERSON_CREATE: PersonCreatePayload,
    RequestKind.PERSON_UPDATE: PersonUpdatePayload,
    RequestKind.PERSON_MERGE: PersonMergePayload,
    RequestKind.PERSON_DELETE: PersonDeletePayload,
    RequestKind.RELATION_CREATE: RelationPayload,
    RequestKind.RELATION_DELETE: RelationPayload,
    RequestKind.ACCOUNT_LINK: AccountLinkPayload,
}

KIND_LABELS = {
    RequestKind.PERSON_CREATE: "thêm người",
    RequestKind.PERSON_UPDATE: "sửa thông tin",
    RequestKind.PERSON_DELETE: "xoá người",
    RequestKind.RELATION_CREATE: "thêm quan hệ",
    RequestKind.RELATION_DELETE: "xoá quan hệ",
    RequestKind.MEDIA_UPLOAD: "tải ảnh",
    RequestKind.PERSON_MERGE: "gộp hồ sơ",
    RequestKind.POST_CREATE: "đăng bản tin",
    RequestKind.ACCOUNT_LINK: "nhận hồ sơ",
}


def normalize_payload(kind: RequestKind, payload: dict[str, Any]) -> dict[str, Any]:
    """Validate & chuẩn hoá payload. Với sửa: giữ đúng các trường được gửi (exclude_unset)."""
    model = PAYLOAD_MODELS.get(kind)
    if model is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Loại đề xuất không hợp lệ."
        )
    try:
        return model.model_validate(payload).model_dump(mode="json", exclude_unset=True)
    except ValidationError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=exc.errors(include_url=False, include_context=False, include_input=False),
        ) from exc


async def build_snapshot(db: AsyncSession, kind: RequestKind, payload: dict[str, Any]) -> dict:
    """Trạng thái hiện tại của hồ sơ bị sửa → để so sánh & phát hiện xung đột khi duyệt."""
    if kind == RequestKind.PERSON_UPDATE:
        person = await people.get_person(db, uuid.UUID(payload["person_id"]))
        if person:
            snap = await people.snapshot(db, person)
            return {
                "version": person.version,
                "fields": {f: snap.get(f) for f in payload.get("changes", {})},
            }
    return {}


def _issues_problem(result: integrity.CheckResult, message: str) -> HTTPException:
    return HTTPException(
        status.HTTP_409_CONFLICT,
        detail={"message": message, **result.as_dict()},
    )


def target_of(kind: RequestKind, payload: dict[str, Any]) -> uuid.UUID | None:
    if kind in (RequestKind.PERSON_UPDATE, RequestKind.PERSON_DELETE, RequestKind.ACCOUNT_LINK):
        return uuid.UUID(payload["person_id"])
    if kind == RequestKind.PERSON_CREATE:
        pid = payload.get("relation", {}).get("person_id")
        return uuid.UUID(pid) if pid else None
    if kind in (RequestKind.RELATION_CREATE, RequestKind.RELATION_DELETE):
        rel = payload["relation"]
        return uuid.UUID(rel.get("child_id") or rel.get("partner_a_id"))
    if kind == RequestKind.PERSON_MERGE:
        return uuid.UUID(payload["keep_id"])
    if kind == RequestKind.MEDIA_UPLOAD:
        pid = payload.get("avatar_for") or next(iter(payload.get("person_ids") or []), None)
        return uuid.UUID(pid) if pid else None
    return None


async def _apply_and_close(
    db: AsyncSession,
    req: ChangeRequest,
    reviewer: User,
    ip: str | None,
    note: str | None,
) -> None:
    try:
        await apply_request(db, req, actor_id=reviewer.id, ip=ip)
    except ApplyError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    req.status = RequestStatus.APPROVED
    req.reviewed_by = reviewer.id
    req.reviewed_at = utcnow()
    req.review_note = note


def media_label(payload: dict[str, Any]) -> str:
    n = len(payload.get("items", []))
    first = (payload.get("items") or [{}])[0].get("caption")
    return first if n == 1 and first else f"{n} ảnh/tài liệu"


async def _target_name(db: AsyncSession, req: ChangeRequest) -> str | None:
    if req.kind == RequestKind.PERSON_CREATE:
        return req.payload.get("person", {}).get("full_name")
    if req.kind == RequestKind.POST_CREATE:
        return req.payload.get("title")
    if req.kind == RequestKind.MEDIA_UPLOAD:
        return media_label(req.payload)
    if req.target_person_id:
        p = await db.get(Person, req.target_person_id)
        return p.full_name if p else None
    return None


async def submit(
    db: AsyncSession,
    *,
    user: User,
    kind: RequestKind,
    payload: dict[str, Any],
    note: str | None,
    acknowledged: list[str],
    ip: str | None,
    resubmit_of: uuid.UUID | None = None,
) -> ChangeRequest:
    data = normalize_payload(kind, payload)
    previous = await _resubmit_source(db, user, kind, resubmit_of) if resubmit_of else None
    if (kind == RequestKind.ACCOUNT_LINK or data.get("link_me")) and user.person_id:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Tài khoản của bạn đã gắn với một hồ sơ trong cây. "
            "Nếu gắn nhầm, hãy liên hệ ban quản trị.",
        )
    if kind == RequestKind.ACCOUNT_LINK or data.get("link_me"):
        waiting = (
            await db.execute(
                select(ChangeRequest.id).where(
                    ChangeRequest.submitted_by == user.id,
                    ChangeRequest.status == RequestStatus.PENDING,
                    (ChangeRequest.kind == RequestKind.ACCOUNT_LINK)
                    | (ChangeRequest.payload["link_me"].astext == "true"),
                )
            )
        ).first()
        if waiting:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Bạn đã có một đề xuất nhận hồ sơ đang chờ duyệt.",
            )
    same = (
        await db.execute(
            select(ChangeRequest.id).where(
                ChangeRequest.submitted_by == user.id,
                ChangeRequest.status == RequestStatus.PENDING,
                ChangeRequest.kind == kind,
                ChangeRequest.payload == cast(data, JSONB),
            )
        )
    ).first()
    if same:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Bạn đã gửi đúng đề xuất này và nó đang chờ duyệt (xem mục Đề xuất của tôi).",
        )
    media_ids = media_svc.ids_in_payload(kind.value, data)
    if media_ids:
        media_svc.ensure_owned(await media_svc.load_many(db, media_ids), media_ids, user)
    result = await integrity.check(db, kind, data)
    if result.errors:
        raise _issues_problem(result, "Đề xuất có lỗi cần sửa trước khi gửi.")

    is_admin = user.role == UserRole.ADMIN
    warning_keys = {i.key() for i in result.warnings}
    if is_admin and not warning_keys <= set(acknowledged):
        raise _issues_problem(result, "Hãy kiểm tra và xác nhận các cảnh báo trước khi lưu.")
    if not is_admin and warning_keys and not (note and note.strip()):
        raise _issues_problem(
            result, "Có cảnh báo cần lưu ý. Hãy ghi lý do để ban quản trị xem xét."
        )

    req = ChangeRequest(
        kind=kind,
        payload=data,
        base_snapshot=await build_snapshot(db, kind, data),
        issues=[i.as_dict() for i in result.issues],
        acknowledged_issues=sorted(warning_keys) if is_admin else [],
        submitter_note=note,
        submitted_by=user.id,
        target_person_id=target_of(kind, data),
        resubmitted_from_id=previous.id if previous else None,
    )
    db.add(req)
    await db.flush()

    target_name = await _target_name(db, req)
    data_for_notice = {
        "actor_name": user.full_name,
        "kind": kind.value,
        "kind_label": KIND_LABELS.get(kind, kind.value),
        "target_name": target_name,
        "request_id": str(req.id),
        "resubmitted": previous is not None,
        "warning_count": len(result.warnings),
    }
    if is_admin:
        # Admin: tự duyệt ngay, vẫn ghi lịch sử và báo các admin khác.
        await _apply_and_close(db, req, user, ip, note)
        await notify_admins(
            db,
            type="request.self_approved",
            ref_type="request",
            ref_id=req.id,
            exclude_user_id=user.id,
            data={**data_for_notice, "target_name": await _target_name(db, req)},
        )
    else:
        audit(
            db,
            action="request.submitted",
            entity="request",
            entity_id=req.id,
            actor_id=user.id,
            request_id=req.id,
            ip=ip,
        )
        await notify_admins(
            db,
            type="request.submitted",
            ref_type="request",
            ref_id=req.id,
            data=data_for_notice,
            email_template="new_request",
        )
    await db.commit()
    return req


async def _resubmit_source(
    db: AsyncSession, user: User, kind: RequestKind, request_id: uuid.UUID
) -> ChangeRequest:
    """Chỉ gửi lại đề xuất của chính mình đã bị từ chối (hoặc đã rút), cùng loại."""
    prev = await db.get(ChangeRequest, request_id)
    if prev is None or prev.submitted_by != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy đề xuất cũ.")
    if prev.status not in (RequestStatus.REJECTED, RequestStatus.WITHDRAWN):
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Chỉ gửi lại được đề xuất đã bị từ chối hoặc đã rút."
        )
    if prev.kind != kind:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Đề xuất gửi lại phải cùng loại."
        )
    again = (
        await db.execute(
            select(ChangeRequest.id).where(
                ChangeRequest.resubmitted_from_id == prev.id,
                ChangeRequest.status.in_([RequestStatus.PENDING, RequestStatus.APPROVED]),
            )
        )
    ).first()
    if again:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Đề xuất này đã được gửi lại rồi.")
    return prev


async def recheck(db: AsyncSession, req: ChangeRequest) -> integrity.CheckResult:
    return await integrity.check(
        db, req.kind, req.payload, base_snapshot=req.base_snapshot, request_id=req.id
    )


async def approve(
    db: AsyncSession,
    *,
    req: ChangeRequest,
    admin: User,
    payload_override: dict[str, Any] | None,
    acknowledged: list[str],
    note: str | None,
    ip: str | None,
) -> ChangeRequest:
    if req.status != RequestStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Đề xuất không còn ở trạng thái chờ.")
    if payload_override is not None:
        new_payload = normalize_payload(req.kind, payload_override)
        if new_payload != req.payload:
            # File admin bỏ ra khỏi đề xuất thì loại luôn.
            kept = set(media_svc.ids_in_payload(req.kind.value, new_payload))
            dropped = [
                m for m in media_svc.ids_in_payload(req.kind.value, req.payload) if m not in kept
            ]
            await media_svc.discard(db, dropped)
            audit(
                db,
                action="request.edited_by_admin",
                entity="request",
                entity_id=req.id,
                actor_id=admin.id,
                before=req.payload,
                after=new_payload,
                request_id=req.id,
                ip=ip,
            )
            req.payload = new_payload
    result = await recheck(db, req)
    req.issues = [i.as_dict() for i in result.issues]
    if result.errors:
        raise _issues_problem(result, "Đề xuất có lỗi chặn, không thể duyệt.")
    warning_keys = {i.key() for i in result.warnings}
    if not warning_keys <= set(acknowledged):
        raise _issues_problem(result, "Hãy tick xác nhận đã kiểm tra từng cảnh báo.")
    req.acknowledged_issues = sorted(warning_keys)

    await _apply_and_close(db, req, admin, ip, note)
    audit(
        db,
        action="request.approved",
        entity="request",
        entity_id=req.id,
        actor_id=admin.id,
        after={"note": note, "acknowledged": req.acknowledged_issues},
        request_id=req.id,
        ip=ip,
    )
    await _notify_review(db, req, admin, "request.approved", note)
    await db.commit()
    return req


async def reject(
    db: AsyncSession, *, req: ChangeRequest, admin: User, note: str | None, ip: str | None
) -> ChangeRequest:
    if req.status != RequestStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Đề xuất không còn ở trạng thái chờ.")
    req.status = RequestStatus.REJECTED
    await media_svc.discard(db, media_svc.ids_in_payload(req.kind.value, req.payload))
    req.reviewed_by = admin.id
    req.reviewed_at = utcnow()
    req.review_note = note
    audit(
        db,
        action="request.rejected",
        entity="request",
        entity_id=req.id,
        actor_id=admin.id,
        after={"note": note},
        request_id=req.id,
        ip=ip,
    )
    await _notify_review(db, req, admin, "request.rejected", note)
    await db.commit()
    return req


async def _notify_review(
    db: AsyncSession, req: ChangeRequest, admin: User, type: str, note: str | None
) -> None:
    submitter = await db.get(User, req.submitted_by)
    target_name = await _target_name(db, req)
    data = {
        "actor_name": admin.full_name,
        "kind": req.kind.value,
        "kind_label": KIND_LABELS.get(req.kind, req.kind.value),
        "target_name": target_name,
        "note": note,
        "request_id": str(req.id),
    }
    if submitter and submitter.id != admin.id:
        db.add(
            Notification(
                user_id=submitter.id, type=type, ref_type="request", ref_id=req.id, data=data
            )
        )
        enqueue_email(
            db,
            submitter.email,
            "request_reviewed",
            full_name=submitter.full_name,
            approved=type == "request.approved",
            **{
                k: v
                for k, v in data.items()
                if k in ("actor_name", "kind_label", "target_name", "note")
            },
        )
    await notify_admins(
        db, type=type, ref_type="request", ref_id=req.id, exclude_user_id=admin.id, data=data
    )


async def withdraw(db: AsyncSession, *, req: ChangeRequest, user: User) -> ChangeRequest:
    if req.submitted_by != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy đề xuất.")
    if req.status != RequestStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Chỉ rút được đề xuất đang chờ duyệt.")
    req.status = RequestStatus.WITHDRAWN
    await media_svc.discard(db, media_svc.ids_in_payload(req.kind.value, req.payload))
    audit(
        db,
        action="request.withdrawn",
        entity="request",
        entity_id=req.id,
        actor_id=user.id,
        request_id=req.id,
    )
    await db.commit()
    return req


async def pending_for_target(
    db: AsyncSession, target_id: uuid.UUID, exclude: uuid.UUID
) -> list[ChangeRequest]:
    stmt = select(ChangeRequest).where(
        ChangeRequest.target_person_id == target_id,
        ChangeRequest.status == RequestStatus.PENDING,
        ChangeRequest.id != exclude,
    )
    return list((await db.execute(stmt)).scalars())
