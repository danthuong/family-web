"""Ảnh & tài liệu.

Tải lên: xin URL (POST /media/uploads) → trình duyệt PUT thẳng vào kho → POST /media/{id}/finalize
(giao cho worker kiểm tra, mã hoá lại) → hỏi GET /media/{id}/upload tới khi xong.
Sau đó file được gắn vào một đề xuất (media_upload, post_create, ...) hoặc admin gắn trực tiếp.
Xem file: /media/{id}/thumb|file → chuyển hướng 302
tới URL ký ngắn hạn, chỉ sau khi kiểm tra quyền.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select, update

from app.api.deps import DB, Admin, Member, client_ip
from app.models import Media, MediaPerson, Person
from app.models.enums import MediaStatus
from app.schemas.media import MediaEditIn, MediaOut, MediaPage, UploadIn, UploadOut, UploadStatusOut
from app.services import idempotency, rate_limit, storage
from app.services import media as svc
from app.services.audit import audit
from app.services.media_jobs import enqueue_processing

router = APIRouter(prefix="/media", tags=["media"])
admin_router = APIRouter(prefix="/media", tags=["admin"])

HOUR = 3600
# Trình duyệt được giữ chuyển hướng này một lúc (ngắn hơn hạn của URL ký).
REDIRECT_CACHE = "private, max-age=240"


def _unavailable() -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="Kho ảnh chưa được cấu hình.")


@router.post("/uploads", status_code=status.HTTP_201_CREATED)
async def create_upload(
    body: UploadIn, auth: Member, db: DB, key: idempotency.Key = None
) -> UploadOut:
    return await idempotency.run(  # type: ignore[return-value]
        db,
        user_id=auth.user.id,
        key=key,
        scope="media.upload",
        body=body,
        status_code=201,
        handler=lambda: _create_upload(body, auth, db),
    )


async def _create_upload(body: UploadIn, auth: Member, db: DB) -> UploadOut:
    if not storage.enabled():
        raise _unavailable()
    if body.content_type not in svc.ALLOWED_TYPES:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Chỉ nhận ảnh JPG, PNG, WebP, GIF hoặc tài liệu PDF.",
        )
    if body.size > svc.max_upload_bytes():
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail=svc.TOO_LARGE)
    await rate_limit.enforce(db, f"upload:user:{auth.user.id}", limit=200, window_seconds=HOUR)
    media_id = uuid.uuid4()
    key = svc.raw_key(media_id)
    db.add(
        Media(
            id=media_id,
            r2_key=key,
            mime=body.content_type,
            size=body.size,
            filename=svc.safe_filename(body.filename),
            status=MediaStatus.QUARANTINE,
            uploaded_by=auth.user.id,
        )
    )
    await db.commit()
    return UploadOut(
        id=media_id,
        upload_url=storage.presign_put(key, body.content_type, body.size),
        headers={"Content-Type": body.content_type},
    )


async def _own_upload(db: DB, media_id: uuid.UUID, auth: Member) -> Media:
    media = await db.get(Media, media_id, populate_existing=True)
    if media is None or media.uploaded_by != auth.user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=svc.NOT_FOUND)
    return media


async def _upload_status(db: DB, media: Media) -> UploadStatusOut:
    if media.status in (MediaStatus.PENDING, MediaStatus.APPROVED):
        return UploadStatusOut(id=media.id, state="ready", media=(await svc.to_out(db, [media]))[0])
    if media.status == MediaStatus.PROCESSING:
        return UploadStatusOut(id=media.id, state="processing")
    if media.status == MediaStatus.REJECTED and media.process_error:
        return UploadStatusOut(id=media.id, state="failed", error=media.process_error)
    if media.status == MediaStatus.QUARANTINE:
        return UploadStatusOut(id=media.id, state="waiting")
    raise HTTPException(status.HTTP_404_NOT_FOUND, detail=svc.NOT_FOUND)


@router.post("/{media_id}/finalize")
async def finalize_upload(media_id: uuid.UUID, auth: Member, db: DB) -> UploadStatusOut:
    """Trình duyệt báo đã gửi xong file → giao cho worker. Gọi lại nhiều lần cũng chỉ một job."""
    media = await _own_upload(db, media_id, auth)
    if media.status != MediaStatus.QUARANTINE:
        return await _upload_status(db, media)
    if not storage.enabled():
        raise _unavailable()
    await db.commit()  # trả kết nối database trong lúc hỏi kho file

    size = await storage.head_size(svc.raw_key(media_id))
    if size is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Chưa nhận được file. Hãy thử lại.")
    too_large = size > svc.max_upload_bytes()
    # Chỉ request đổi được trạng thái mới tạo job, kể cả khi hai request tới cùng lúc.
    claimed = await db.scalar(
        update(Media)
        .where(Media.id == media_id, Media.status == MediaStatus.QUARANTINE)
        .values(
            status=MediaStatus.REJECTED if too_large else MediaStatus.PROCESSING,
            process_error=svc.TOO_LARGE if too_large else None,
        )
        .returning(Media.id)
    )
    if claimed and not too_large:
        enqueue_processing(db, media_id)
    await db.commit()
    if claimed and too_large:
        await storage.delete(svc.raw_key(media_id))
    return await _upload_status(db, await _own_upload(db, media_id, auth))


@router.get("/{media_id}/upload")
async def upload_status(media_id: uuid.UUID, auth: Member, db: DB) -> UploadStatusOut:
    """Trình duyệt hỏi định kỳ trong lúc chờ worker xử lý."""
    return await _upload_status(db, await _own_upload(db, media_id, auth))


@router.get("")
async def list_media(
    db: DB,
    person_id: uuid.UUID | None = None,
    kind: Annotated[str | None, Query(pattern="^(image|document)$")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 40,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> MediaPage:
    """Thư viện: chỉ file đã duyệt, mới nhất trước."""
    stmt = select(Media).where(Media.status == MediaStatus.APPROVED)
    if person_id:
        stmt = stmt.join(MediaPerson, MediaPerson.media_id == Media.id).where(
            MediaPerson.person_id == person_id
        )
    if kind == "document":
        stmt = stmt.where(Media.mime == svc.PDF_TYPE)
    elif kind == "image":
        stmt = stmt.where(Media.mime != svc.PDF_TYPE)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = await db.execute(
        stmt.order_by(Media.created_at.desc(), Media.id).limit(limit).offset(offset)
    )
    return MediaPage(items=await svc.to_out(db, list(rows.scalars())), total=total)


@router.get("/{media_id}")
async def get_media(media_id: uuid.UUID, auth: Member, db: DB) -> MediaOut:
    media = await svc.get_viewable(db, media_id, auth.user)
    return (await svc.to_out(db, [media]))[0]


def _redirect(url: str) -> RedirectResponse:
    return RedirectResponse(url, status.HTTP_302_FOUND, headers={"Cache-Control": REDIRECT_CACHE})


@router.get("/{media_id}/thumb", include_in_schema=False)
async def media_thumb(media_id: uuid.UUID, auth: Member, db: DB) -> RedirectResponse:
    media = await svc.get_viewable(db, media_id, auth.user)
    if not storage.enabled():
        raise _unavailable()
    key = media.thumb_key or media.r2_key
    return _redirect(
        storage.presign_get(key, content_type="image/webp" if media.thumb_key else media.mime)
    )


@router.get("/{media_id}/file", include_in_schema=False)
async def media_file(
    media_id: uuid.UUID, auth: Member, db: DB, download: bool = False
) -> RedirectResponse:
    media = await svc.get_viewable(db, media_id, auth.user)
    if not storage.enabled():
        raise _unavailable()
    is_pdf = media.mime == svc.PDF_TYPE
    # PDF luôn tải về (không mở trong trang); ảnh thì xem trực tiếp, trừ khi bấm "Tải về".
    name = None
    if is_pdf or download:
        base = (media.filename or "tep").rsplit(".", 1)[0]
        name = f"{base}.{'pdf' if is_pdf else 'webp'}"
    return _redirect(storage.presign_get(media.r2_key, content_type=media.mime, download_name=name))


# ---------- Admin ----------


async def _check_people(db: DB, person_ids: list[uuid.UUID]) -> None:
    if not person_ids:
        return
    found = set(
        (
            await db.execute(
                select(Person.id).where(Person.id.in_(person_ids), Person.deleted_at.is_(None))
            )
        ).scalars()
    )
    if found != set(person_ids):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Có người không tồn tại.")


@admin_router.patch("/{media_id}")
async def edit_media(
    media_id: uuid.UUID, body: MediaEditIn, request: Request, auth: Admin, db: DB
) -> MediaOut:
    media = await db.get(Media, media_id, with_for_update=True)
    if media is None or media.status != MediaStatus.APPROVED:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=svc.NOT_FOUND)
    person_ids = list(dict.fromkeys(body.person_ids))
    await _check_people(db, person_ids)
    old_people = sorted(
        str(x)
        for x in (
            await db.execute(select(MediaPerson.person_id).where(MediaPerson.media_id == media.id))
        ).scalars()
    )
    before = {"caption": media.caption, "taken_y": media.taken_y, "people": old_people}
    media.caption = body.caption
    media.taken_y = body.taken_y
    await svc.set_people(db, media.id, person_ids)
    audit(
        db,
        action="media.updated",
        entity="media",
        entity_id=media.id,
        actor_id=auth.user.id,
        before=before,
        after={
            "caption": media.caption,
            "taken_y": media.taken_y,
            "people": sorted(str(x) for x in person_ids),
        },
        ip=client_ip(request),
    )
    await db.commit()
    return (await svc.to_out(db, [media]))[0]


@admin_router.delete("/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(media_id: uuid.UUID, request: Request, auth: Admin, db: DB) -> None:
    """Gỡ khỏi thư viện; worker sẽ xoá hẳn file."""
    media = await db.get(Media, media_id, with_for_update=True)
    if media is None or media.status != MediaStatus.APPROVED:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=svc.NOT_FOUND)
    media.status = MediaStatus.REJECTED
    # Bỏ liên kết ảnh đại diện; liên kết bản tin/người giữ lại nhưng không hiển thị nữa.
    for person in (
        await db.execute(select(Person).where(Person.avatar_media_id == media.id))
    ).scalars():
        person.avatar_media_id = None
    audit(
        db,
        action="media.deleted",
        entity="media",
        entity_id=media.id,
        actor_id=auth.user.id,
        before={"caption": media.caption, "filename": media.filename},
        ip=client_ip(request),
    )
    await db.commit()
