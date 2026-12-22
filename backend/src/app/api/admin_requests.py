import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import func, select

from app.api.deps import DB, Admin, client_ip
from app.api.requests import base_query, build_detail, to_out
from app.models import ChangeRequest
from app.models.enums import RequestKind, RequestStatus
from app.schemas.requests import RequestDetail, RequestPage, ReviewIn
from app.services import requests as svc

router = APIRouter(prefix="/requests", tags=["admin"])


@router.get("")
async def list_requests(
    db: DB,
    status_: Annotated[RequestStatus, Query(alias="status")] = RequestStatus.PENDING,
    kind: RequestKind | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> RequestPage:
    cond = [ChangeRequest.status == status_]
    if kind:
        cond.append(ChangeRequest.kind == kind)
    total = (
        await db.execute(select(func.count()).select_from(ChangeRequest).where(*cond))
    ).scalar_one()
    order = (
        ChangeRequest.submitted_at.asc()  # chờ lâu nhất lên trước
        if status_ == RequestStatus.PENDING
        else ChangeRequest.reviewed_at.desc().nulls_last()
    )
    rows = await db.execute(base_query().where(*cond).order_by(order).limit(limit).offset(offset))
    return RequestPage(items=[to_out(r) for r in rows], total=total)


@router.get("/counts")
async def counts(db: DB) -> dict[str, int]:
    pending = (
        await db.execute(
            select(func.count())
            .select_from(ChangeRequest)
            .where(ChangeRequest.status == RequestStatus.PENDING)
        )
    ).scalar_one()
    return {"pending": pending}


async def _load(db: DB, request_id: uuid.UUID) -> ChangeRequest:
    req = await db.get(ChangeRequest, request_id, with_for_update=True)
    if req is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy đề xuất.")
    return req


@router.get("/{request_id}")
async def detail(request_id: uuid.UUID, db: DB) -> RequestDetail:
    req = await db.get(ChangeRequest, request_id)
    if req is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy đề xuất.")
    return await build_detail(db, req)


@router.post("/{request_id}/approve")
async def approve(
    request_id: uuid.UUID, body: ReviewIn, request: Request, auth: Admin, db: DB
) -> RequestDetail:
    req = await svc.approve(
        db,
        req=await _load(db, request_id),
        admin=auth.user,
        payload_override=body.payload,
        acknowledged=body.acknowledged,
        note=body.note,
        ip=client_ip(request),
    )
    return await build_detail(db, req)


@router.post("/{request_id}/reject")
async def reject(
    request_id: uuid.UUID, body: ReviewIn, request: Request, auth: Admin, db: DB
) -> RequestDetail:
    req = await svc.reject(
        db, req=await _load(db, request_id), admin=auth.user, note=body.note, ip=client_ip(request)
    )
    return await build_detail(db, req)


__all__ = ["router", "to_out"]
