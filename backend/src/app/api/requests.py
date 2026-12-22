"""Đề xuất của member (admin dùng chung endpoint gửi, được tự duyệt)."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import aliased

from app.api.deps import DB, Member, client_ip
from app.models import ChangeRequest, Person, User
from app.models.enums import RequestKind, RequestStatus, UserRole
from app.schemas.requests import (
    CandidateOut,
    CheckIn,
    CheckOut,
    DiffRow,
    IssueOut,
    RelatedPerson,
    RequestDetail,
    RequestOut,
    RequestPage,
    SubmitIn,
)
from app.services import idempotency, integrity, people, rate_limit
from app.services import requests as svc

router = APIRouter(prefix="/requests", tags=["requests"])

Submitter, Reviewer, Target = aliased(User), aliased(User), aliased(Person)


def base_query():  # type: ignore[no-untyped-def]
    return (
        select(ChangeRequest, Submitter.full_name, Reviewer.full_name, Target.full_name)
        .outerjoin(Submitter, Submitter.id == ChangeRequest.submitted_by)
        .outerjoin(Reviewer, Reviewer.id == ChangeRequest.reviewed_by)
        .outerjoin(Target, Target.id == ChangeRequest.target_person_id)
    )


def to_out(row: Any) -> RequestOut:
    req, submitter, reviewer, target = row
    name = target
    if req.kind == RequestKind.PERSON_CREATE:
        name = req.payload.get("person", {}).get("full_name")
    elif req.kind == RequestKind.POST_CREATE:
        name = req.payload.get("title")
    return RequestOut(
        id=req.id,
        kind=req.kind,
        status=req.status,
        payload=req.payload,
        target_person_id=req.target_person_id,
        target_name=name,
        submitter_note=req.submitter_note,
        submitted_by_name=submitter,
        submitted_at=req.submitted_at,
        reviewed_by_name=reviewer,
        reviewed_at=req.reviewed_at,
        review_note=req.review_note,
        resubmitted_from_id=req.resubmitted_from_id,
        issue_count=len(req.issues or []),
        warning_count=sum(1 for i in req.issues or [] if i.get("severity") != "info"),
    )


async def build_detail(db: DB, req: ChangeRequest) -> RequestDetail:
    row = (await db.execute(base_query().where(ChangeRequest.id == req.id))).one()
    out = to_out(row)
    if req.status == RequestStatus.PENDING:
        result = await svc.recheck(db, req)
        issues, candidates = result.issues, result.candidates
        issue_dicts = [i.as_dict() for i in issues]
        cand = [CandidateOut(**c.__dict__) for c in candidates]
    else:
        issue_dicts, cand = req.issues or [], []

    diff: list[DiffRow] = []
    if req.kind == RequestKind.PERSON_UPDATE:
        person = await people.get_person(db, uuid.UUID(req.payload["person_id"]))
        current = await people.snapshot(db, person) if person else {}
        base_fields = (req.base_snapshot or {}).get("fields", {})
        for f, v in req.payload.get("changes", {}).items():
            diff.append(
                DiffRow(
                    field=f,
                    base=base_fields.get(f),
                    current=current.get(f),
                    proposed=v,
                    changed_since=f in base_fields and base_fields[f] != current.get(f),
                )
            )

    ids: set[str] = {i for x in issue_dicts for i in x.get("person_ids", [])}
    ids |= {c.id for c in cand}
    for key in ("person_id", "keep_id", "remove_id", "avatar_for"):
        if req.payload.get(key):
            ids.add(req.payload[key])
    ids |= {x for x in req.payload.get("person_ids") or [] if isinstance(x, str)}
    rel = req.payload.get("relation") or {}
    ids |= {v for k, v in rel.items() if k.endswith("_id") and isinstance(v, str)}
    valid_ids = []
    for i in ids:
        try:
            valid_ids.append(uuid.UUID(i))
        except ValueError:
            continue
    persons = (
        (await db.execute(select(Person).where(Person.id.in_(valid_ids)))).scalars().all()
        if valid_ids
        else []
    )
    related = (
        [r.id for r in await svc.pending_for_target(db, req.target_person_id, req.id)]
        if req.target_person_id and req.status == RequestStatus.PENDING
        else []
    )
    previous = None
    if req.resubmitted_from_id:
        prev_row = (
            await db.execute(base_query().where(ChangeRequest.id == req.resubmitted_from_id))
        ).first()
        previous = to_out(prev_row) if prev_row else None
    resubmitted_as = (
        await db.execute(
            select(ChangeRequest.id)
            .where(ChangeRequest.resubmitted_from_id == req.id)
            .order_by(ChangeRequest.submitted_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return RequestDetail(
        **out.model_dump(),
        previous=previous,
        resubmitted_as_id=resubmitted_as,
        issues=[IssueOut(**i) for i in issue_dicts],
        candidates=cand,
        diff=diff,
        acknowledged_issues=req.acknowledged_issues or [],
        related_pending=related,
        persons=[
            RelatedPerson(
                id=p.id,
                full_name=p.full_name,
                birth_y=p.birth_y,
                death_y=p.death_y,
                generation=p.generation,
            )
            for p in persons
        ],
    )


@router.post("/check")
async def check(body: CheckIn, auth: Member, db: DB) -> CheckOut:
    """Kiểm tra trùng/xung đột ngay khi đang điền form (chưa lưu gì)."""
    await rate_limit.enforce(db, f"check:user:{auth.user.id}", limit=240, window_seconds=600)
    data = svc.normalize_payload(body.kind, body.payload)
    result = await integrity.check(db, body.kind, data)
    return CheckOut(**result.as_dict())


@router.post("", status_code=status.HTTP_201_CREATED)
async def submit(
    body: SubmitIn, request: Request, auth: Member, db: DB, key: idempotency.Key = None
) -> RequestOut:
    if auth.user.role != UserRole.ADMIN:
        await rate_limit.enforce(db, f"submit:user:{auth.user.id}", limit=60, window_seconds=3600)

    async def work() -> RequestOut:
        req = await svc.submit(
            db,
            user=auth.user,
            kind=body.kind,
            payload=body.payload,
            note=body.note,
            acknowledged=body.acknowledged,
            ip=client_ip(request),
            resubmit_of=body.resubmit_of,
        )
        row = (await db.execute(base_query().where(ChangeRequest.id == req.id))).one()
        return to_out(row)

    return await idempotency.run(  # type: ignore[return-value]
        db,
        user_id=auth.user.id,
        key=key,
        scope="requests.submit",
        body=body,
        status_code=201,
        handler=work,
    )


@router.get("/mine")
async def mine(
    auth: Member,
    db: DB,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> RequestPage:
    stmt = base_query().where(ChangeRequest.submitted_by == auth.user.id)
    total = (
        await db.execute(
            select(func.count())
            .select_from(ChangeRequest)
            .where(ChangeRequest.submitted_by == auth.user.id)
        )
    ).scalar_one()
    rows = await db.execute(
        stmt.order_by(ChangeRequest.submitted_at.desc()).limit(limit).offset(offset)
    )
    return RequestPage(items=[to_out(r) for r in rows], total=total)


async def _own_or_admin(
    db: DB, request_id: uuid.UUID, auth: Member, *, lock: bool = False
) -> ChangeRequest:
    # lock: khoá dòng để rút đề xuất không ghi đè lên một lần duyệt đang diễn ra.
    req = await db.get(ChangeRequest, request_id, with_for_update=lock)
    if req is None or (req.submitted_by != auth.user.id and auth.user.role != UserRole.ADMIN):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy đề xuất.")
    return req


@router.get("/{request_id}")
async def get_request(request_id: uuid.UUID, auth: Member, db: DB) -> RequestDetail:
    return await build_detail(db, await _own_or_admin(db, request_id, auth))


@router.post("/{request_id}/withdraw")
async def withdraw(request_id: uuid.UUID, auth: Member, db: DB) -> RequestOut:
    req = await svc.withdraw(
        db, req=await _own_or_admin(db, request_id, auth, lock=True), user=auth.user
    )
    row = (await db.execute(base_query().where(ChangeRequest.id == req.id))).one()
    return to_out(row)
