"""Ảnh & tài liệu: xử lý file tải lên, quyền xem, gắn vào thư viện/bản tin.

Vòng đời một file:
    QUARANTINE (vừa xin URL, file thô ở q/<id>)
      └─ finalize → PROCESSING: worker mã hoá lại ảnh (bỏ EXIF/GPS, loại file nguỵ trang)
           └─ PENDING (m/<id>/...), hoặc REJECTED kèm lý do nếu file không hợp lệ
           └─ được duyệt (đề xuất media_upload / post_create, hoặc admin gắn trực tiếp) → APPROVED
           └─ đề xuất bị từ chối / rút lại → REJECTED → worker xoá file
File PENDING chỉ người tải lên và admin xem được; APPROVED thì mọi thành viên.
"""

import hashlib
import io
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import Media, MediaPerson, Person, PostMedia, User
from app.models.enums import MediaStatus, UserRole
from app.schemas.media import MediaOut, PersonRef

IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
PDF_TYPE = "application/pdf"
ALLOWED_TYPES = IMAGE_TYPES | {PDF_TYPE}
PIL_FORMATS = {"JPEG", "PNG", "WEBP", "GIF", "MPO"}

FULL_PX = 2048
THUMB_PX = 480
# Chặn "bom giải nén": ảnh khai báo kích thước khổng lồ.
Image.MAX_IMAGE_PIXELS = 50_000_000
# Dấu hiệu PDF có thể chạy mã / nhúng file — không nhận.
PDF_DANGER = (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/OpenAction", b"/AA")

NOT_FOUND = "Không tìm thấy ảnh hoặc tài liệu."
BAD_FILE = "File không hợp lệ."
TOO_LARGE = "File quá lớn (tối đa 15MB)."


class InvalidFile(Exception):
    pass


@dataclass
class Processed:
    full_key: str
    full_bytes: bytes
    full_type: str
    thumb_key: str | None
    thumb_bytes: bytes | None
    width: int | None
    height: int | None
    content_hash: str  # băm file gốc


def raw_key(media_id: uuid.UUID) -> str:
    """File thô người dùng gửi, ở khu cách ly."""
    return f"q/{media_id}"


def max_upload_bytes() -> int:
    return get_settings().media_max_upload_bytes


def process(media_id: uuid.UUID, declared_type: str, data: bytes) -> Processed:
    """Chạy trong thread. Không bao giờ lưu nguyên file người dùng gửi nếu là ảnh."""
    if declared_type == PDF_TYPE:
        return _process_pdf(media_id, data)
    return _process_image(media_id, data)


def _process_image(media_id: uuid.UUID, data: bytes) -> Processed:
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in PIL_FORMATS:
                raise InvalidFile("Định dạng ảnh không được hỗ trợ.")
            if probe.width * probe.height > Image.MAX_IMAGE_PIXELS:
                raise InvalidFile("Ảnh quá lớn (quá 50 triệu điểm ảnh).")
            probe.verify()  # phát hiện file hỏng/cắt cụt
        with Image.open(io.BytesIO(data)) as img:
            img.seek(0)  # ảnh động: chỉ lấy khung đầu
            # JPEG: giải nén thẳng ở kích thước nhỏ hơn (vẫn ≥ FULL_PX) → tốn ít RAM hơn nhiều lần.
            img.draft("RGB", (FULL_PX, FULL_PX))
            has_alpha = img.mode in ("RGBA", "LA") or (
                img.mode == "P" and "transparency" in img.info
            )
            mode = "RGBA" if has_alpha else "RGB"
            # Thu nhỏ trước rồi mới xoay, để không giữ nhiều bản ảnh cỡ gốc trong RAM.
            full: Image.Image = img if img.mode == mode else img.convert(mode)
            full.thumbnail((FULL_PX, FULL_PX), Image.Resampling.LANCZOS)
            full = ImageOps.exif_transpose(full)  # xoay đúng chiều trước khi bỏ EXIF
            thumb = full.copy()
            thumb.thumbnail((THUMB_PX, THUMB_PX), Image.Resampling.LANCZOS)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError) as exc:
        raise InvalidFile("File không phải ảnh hợp lệ.") from exc

    def webp(im: Image.Image, quality: int) -> bytes:
        out = io.BytesIO()
        # Ảnh mới hoàn toàn: không mang theo EXIF/GPS/ICC hay dữ liệu ẩn nào.
        im.save(out, "WEBP", quality=quality, method=4)
        return out.getvalue()

    return Processed(
        full_key=f"m/{media_id}/full.webp",
        full_bytes=webp(full, 82),
        full_type="image/webp",
        thumb_key=f"m/{media_id}/thumb.webp",
        thumb_bytes=webp(thumb, 76),
        width=full.width,
        height=full.height,
        content_hash=content_hash(data),
    )


def _process_pdf(media_id: uuid.UUID, data: bytes) -> Processed:
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-2048:]:
        raise InvalidFile("File không phải PDF hợp lệ.")
    if any(marker in data for marker in PDF_DANGER):
        raise InvalidFile("PDF có chứa mã chạy tự động hoặc file nhúng nên không được nhận.")
    return Processed(
        full_key=f"m/{media_id}/doc.pdf",
        full_bytes=data,
        full_type=PDF_TYPE,
        thumb_key=None,
        thumb_bytes=None,
        width=None,
        height=None,
        content_hash=content_hash(data),
    )


def content_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_filename(name: str) -> str:
    """Tên file để hiển thị/tải về: bỏ đường dẫn và ký tự điều khiển."""
    name = name.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(ch for ch in name if ch.isprintable() and ch not in '"<>:|?*')
    return name.strip()[:200] or "tep"


# ---------- Quyền xem ----------


def can_view(media: Media, user: User) -> bool:
    if media.status == MediaStatus.APPROVED:
        return True
    if media.status == MediaStatus.PENDING:
        return user.role == UserRole.ADMIN or media.uploaded_by == user.id
    return False


async def get_viewable(db: AsyncSession, media_id: uuid.UUID, user: User) -> Media:
    media = await db.get(Media, media_id)
    if media is None or not can_view(media, user):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)
    return media


# ---------- Chuyển ra schema ----------


def kind_of(media: Media) -> str:
    return "document" if media.mime == PDF_TYPE else "image"


def thumb_url(media_id: uuid.UUID) -> str:
    return f"/api/media/{media_id}/thumb"


def file_url(media_id: uuid.UUID) -> str:
    return f"/api/media/{media_id}/file"


async def to_out(db: AsyncSession, items: Sequence[Media]) -> list[MediaOut]:
    if not items:
        return []
    ids = [m.id for m in items]
    uploader_ids = {m.uploaded_by for m in items if m.uploaded_by}
    names: dict[uuid.UUID, str] = {}
    if uploader_ids:
        rows = await db.execute(select(User.id, User.full_name).where(User.id.in_(uploader_ids)))
        names = {uid: name for uid, name in rows.all()}
    people: dict[uuid.UUID, list[PersonRef]] = {}
    rows = await db.execute(
        select(MediaPerson.media_id, Person.id, Person.full_name)
        .join(Person, Person.id == MediaPerson.person_id)
        .where(MediaPerson.media_id.in_(ids), Person.deleted_at.is_(None))
        .order_by(Person.generation, Person.birth_y.nulls_last(), Person.full_name)
    )
    for media_id, pid, pname in rows.all():
        people.setdefault(media_id, []).append(PersonRef(id=pid, full_name=pname))
    return [
        MediaOut(
            id=m.id,
            kind=kind_of(m),  # type: ignore[arg-type]
            mime=m.mime,
            status=m.status.value,
            width=m.width,
            height=m.height,
            size=m.size,
            caption=m.caption,
            taken_y=m.taken_y,
            filename=m.filename,
            thumb_url=thumb_url(m.id) if m.thumb_key else None,
            file_url=file_url(m.id),
            uploaded_by_name=names.get(m.uploaded_by) if m.uploaded_by else None,
            created_at=m.created_at,
            people=people.get(m.id, []),
        )
        for m in items
    ]


# ---------- Kiểm tra khi gửi / duyệt ----------


async def load_many(db: AsyncSession, ids: Iterable[uuid.UUID]) -> dict[uuid.UUID, Media]:
    ids = list(dict.fromkeys(ids))
    if not ids:
        return {}
    rows = (await db.execute(select(Media).where(Media.id.in_(ids)))).scalars()
    return {m.id: m for m in rows}


def ensure_owned(found: dict[uuid.UUID, Media], ids: Iterable[uuid.UUID], user: User) -> None:
    """Thành viên chỉ được dùng file do chính mình tải lên (admin thì được dùng mọi file)."""
    if user.role == UserRole.ADMIN:
        return
    for mid in ids:
        m = found.get(mid)
        if m is None or (m.status != MediaStatus.APPROVED and m.uploaded_by != user.id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail=NOT_FOUND)


def usable_issues(found: dict[uuid.UUID, Media], ids: Iterable[uuid.UUID]) -> list[dict[str, Any]]:
    """Lỗi chặn nếu file không còn / chưa xử lý xong. Trả về dict để integrity dựng Issue."""
    out = []
    for mid in ids:
        m = found.get(mid)
        if m is None or m.status not in (MediaStatus.PENDING, MediaStatus.APPROVED):
            out.append(
                {
                    "code": "media_unavailable",
                    "message": "Có ảnh/tài liệu không còn hoặc chưa tải lên xong.",
                    "refs": [str(mid)],
                }
            )
    return out


async def duplicates_of(db: AsyncSession, items: Sequence[Media]) -> list[tuple[Media, Media]]:
    """Cặp (file mới, file đã duyệt có cùng nội dung) — để cảnh báo ảnh trùng."""
    hashes = {m.content_hash: m for m in items if m.content_hash}
    if not hashes:
        return []
    rows = (
        await db.execute(
            select(Media).where(
                Media.content_hash.in_(hashes),
                Media.status == MediaStatus.APPROVED,
                Media.id.not_in([m.id for m in items]),
            )
        )
    ).scalars()
    return [(hashes[old.content_hash], old) for old in rows if old.content_hash]


# ---------- Áp dụng ----------


def approve(items: Iterable[Media]) -> None:
    for m in items:
        m.status = MediaStatus.APPROVED


async def set_people(
    db: AsyncSession, media_id: uuid.UUID, person_ids: Iterable[uuid.UUID]
) -> None:
    await db.execute(delete(MediaPerson).where(MediaPerson.media_id == media_id))
    for pid in dict.fromkeys(person_ids):
        db.add(MediaPerson(media_id=media_id, person_id=pid))


async def set_post_media(
    db: AsyncSession, post_id: uuid.UUID, media_ids: Sequence[uuid.UUID]
) -> None:
    await db.execute(delete(PostMedia).where(PostMedia.post_id == post_id))
    for pos, mid in enumerate(dict.fromkeys(media_ids)):
        db.add(PostMedia(post_id=post_id, media_id=mid, position=pos))


async def post_media(db: AsyncSession, post_id: uuid.UUID) -> list[Media]:
    rows = await db.execute(
        select(Media)
        .join(PostMedia, PostMedia.media_id == Media.id)
        .where(PostMedia.post_id == post_id, Media.status == MediaStatus.APPROVED)
        .order_by(PostMedia.position)
    )
    return list(rows.scalars())


async def discard(db: AsyncSession, ids: Iterable[uuid.UUID]) -> None:
    """Đề xuất bị từ chối/rút: file chưa từng được duyệt → REJECTED (worker sẽ xoá)."""
    found = await load_many(db, ids)
    for m in found.values():
        if m.status in (MediaStatus.PENDING, MediaStatus.PROCESSING, MediaStatus.QUARANTINE):
            m.status = MediaStatus.REJECTED


def ids_in_payload(kind: str, payload: dict[str, Any]) -> list[uuid.UUID]:
    if kind == "media_upload":
        return [uuid.UUID(i["media_id"]) for i in payload.get("items", [])]
    if kind == "post_create":
        ids = [uuid.UUID(x) for x in payload.get("media_ids", [])]
        if payload.get("cover_media_id"):
            ids.insert(0, uuid.UUID(payload["cover_media_id"]))
        return ids
    if kind == "person_update":
        avatar = payload.get("changes", {}).get("avatar_media_id")
        return [uuid.UUID(avatar)] if avatar else []
    return []
