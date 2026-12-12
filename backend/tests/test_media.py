"""Ảnh & tài liệu: tải lên, xử lý, quyền xem, đề xuất/duyệt, gắn vào bản tin, dọn dẹp."""

import io
import uuid
from collections.abc import AsyncIterator
from datetime import timedelta

import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import update

from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import Media
from app.models.enums import MediaStatus
from app.services import storage
from app.worker import cleanup_media
from tests.conftest import login, make_user
from tests.test_admin_users import new_client
from tests.test_genealogy import add
from tests.test_posts import POST, admin  # noqa: F401 — fixture

PDF_OK = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def jpeg_with_gps(color: str = "red", size: tuple[int, int] = (3000, 1500)) -> bytes:
    img = Image.new("RGB", size, color)
    exif = Image.Exif()
    exif[0x010F] = "Camera Hãng X"  # Make
    exif[0x8825] = {1: "N", 2: (21.0, 1.0, 30.0)}  # GPSInfo
    out = io.BytesIO()
    img.save(out, "JPEG", exif=exif)
    return out.getvalue()


@pytest.fixture
async def member() -> AsyncIterator[AsyncClient]:
    async with new_client() as c:
        await make_user(c, "chau@example.com")
        assert await login(c, "chau@example.com") == 200
        yield c


@pytest.fixture
async def other() -> AsyncIterator[AsyncClient]:
    async with new_client() as c:
        await make_user(c, "khac@example.com")
        assert await login(c, "khac@example.com") == 200
        yield c


async def upload(
    c: AsyncClient, data: bytes, ct: str = "image/jpeg", name: str = "ảnh nhà thờ.jpg"
) -> dict:
    res = await c.post(
        "/api/media/uploads", json={"filename": name, "content_type": ct, "size": len(data)}
    )
    assert res.status_code == 201, res.text
    up = res.json()
    put = await c.put(up["upload_url"], content=data, headers=up["headers"])
    assert put.status_code == 200, put.text
    return {"id": up["id"], "finalize": await c.post(f"/api/media/{up['id']}/finalize")}


async def uploaded(c: AsyncClient, data: bytes | None = None, **kw: str) -> str:
    r = await upload(c, data or jpeg_with_gps(), **kw)
    assert r["finalize"].status_code == 200, r["finalize"].text
    return r["id"]


async def fetch(c: AsyncClient, url: str) -> tuple[int, bytes]:
    res = await c.get(url)
    if res.status_code != 302:
        return res.status_code, b""
    target = await c.get(res.headers["location"])
    return target.status_code, target.content


async def test_upload_reencodes_and_strips_metadata(member: AsyncClient) -> None:
    r = await upload(member, jpeg_with_gps())
    out = r["finalize"].json()
    assert out["status"] == "pending" and out["kind"] == "image"
    assert out["mime"] == "image/webp" and max(out["width"], out["height"]) == 2048
    assert out["filename"] == "ảnh nhà thờ.jpg"

    code, body = await fetch(member, out["file_url"])
    assert code == 200
    with Image.open(io.BytesIO(body)) as img:
        assert img.format == "WEBP"
        assert not img.getexif()  # không còn EXIF/GPS
    code, body = await fetch(member, out["thumb_url"])
    with Image.open(io.BytesIO(body)) as img:
        assert max(img.size) == 480
    # File thô đã bị xoá khỏi khu cách ly.
    assert not storage.local_path(f"q/{out['id']}").exists()
    # Gọi finalize lần nữa: trả lại kết quả, không lỗi.
    assert (await member.post(f"/api/media/{out['id']}/finalize")).status_code == 200


async def test_rejects_disguised_and_dangerous_files(member: AsyncClient) -> None:
    fake = await upload(member, b"<script>alert(1)</script>" * 10)
    assert fake["finalize"].status_code == 422
    async with SessionLocal() as db:
        assert (await db.get(Media, uuid.UUID(fake["id"]))).status == MediaStatus.REJECTED

    evil = PDF_OK.replace(b"<<>>endobj", b"<</OpenAction<</S/JavaScript/JS(app.alert(1))>>>>endobj")
    bad_pdf = await upload(member, evil, "application/pdf", "x.pdf")
    assert bad_pdf["finalize"].status_code == 422
    good = await upload(member, PDF_OK, "application/pdf", "gia phả.pdf")
    assert good["finalize"].json()["kind"] == "document"

    res = await member.post(
        "/api/media/uploads", json={"filename": "a.svg", "content_type": "image/svg+xml", "size": 9}
    )
    assert res.status_code == 422
    res = await member.post(
        "/api/media/uploads",
        json={"filename": "a.jpg", "content_type": "image/jpeg", "size": 50 * 1024 * 1024},
    )
    assert res.status_code == 413


async def test_dev_media_signature_required(member: AsyncClient) -> None:
    data = jpeg_with_gps()
    up = (
        await member.post(
            "/api/media/uploads",
            json={"filename": "a.jpg", "content_type": "image/jpeg", "size": len(data)},
        )
    ).json()
    tampered = up["upload_url"].replace("sig=", "sig=0")
    assert (await member.put(tampered, content=data, headers=up["headers"])).status_code == 403
    # Sai dung lượng so với lúc xin URL
    res = await member.put(up["upload_url"], content=data + b"x", headers=up["headers"])
    assert res.status_code == 400
    # Sai loại file
    res = await member.put(up["upload_url"], content=data, headers={"Content-Type": "text/html"})
    assert res.status_code == 400


async def test_pending_visibility(
    admin: AsyncClient,  # noqa: F811
    member: AsyncClient,
    other: AsyncClient,
) -> None:
    mid = await uploaded(member)
    assert (await member.get(f"/api/media/{mid}")).status_code == 200
    assert (await admin.get(f"/api/media/{mid}")).status_code == 200
    assert (await other.get(f"/api/media/{mid}")).status_code == 404
    assert (await other.get(f"/api/media/{mid}/thumb")).status_code == 404
    assert (await other.get("/api/media")).json()["total"] == 0
    # Không dùng được file của người khác trong đề xuất
    res = await other.post(
        "/api/requests", json={"kind": "media_upload", "payload": {"items": [{"media_id": mid}]}}
    )
    assert res.status_code == 404


async def test_media_upload_request_with_avatar(
    admin: AsyncClient,  # noqa: F811
    member: AsyncClient,
    other: AsyncClient,
) -> None:
    root = await add(admin, "root", {"full_name": "Nguyễn Văn Tổ", "gender": "male"})
    a, b = await uploaded(member), await uploaded(member, jpeg_with_gps("blue"))
    payload = {
        "items": [{"media_id": a, "caption": "Cụ Tổ năm 1950"}, {"media_id": b}],
        "person_ids": [root],
        "taken_y": 1950,
        "avatar_for": root,
    }
    res = await member.post("/api/requests", json={"kind": "media_upload", "payload": payload})
    assert res.status_code == 201, res.text
    req = res.json()
    assert req["status"] == "pending" and req["target_person_id"] == root
    detail = (await admin.get(f"/api/admin/requests/{req['id']}")).json()
    assert [x["full_name"] for x in detail["persons"]] == ["Nguyễn Văn Tổ"]
    assert (await other.get(f"/api/media/{a}")).status_code == 404

    res = await admin.post(f"/api/admin/requests/{req['id']}/approve", json={})
    assert res.status_code == 200, res.text
    one = (await other.get(f"/api/media/{a}")).json()
    assert one["status"] == "approved" and one["caption"] == "Cụ Tổ năm 1950"
    assert one["taken_y"] == 1950 and one["people"][0]["id"] == root
    page = (await other.get("/api/media", params={"person_id": root})).json()
    assert page["total"] == 2
    person = (await other.get(f"/api/people/{root}")).json()
    assert person["avatar_url"] == f"/api/media/{a}/thumb"
    code, _ = await fetch(other, person["avatar_url"])
    assert code == 200

    # Admin sửa chú thích / gắn người, rồi gỡ ảnh
    res = await admin.patch(
        f"/api/admin/media/{b}", json={"caption": "Sân nhà thờ", "person_ids": []}
    )
    assert res.status_code == 200 and res.json()["people"] == []
    assert (await admin.delete(f"/api/admin/media/{a}")).status_code == 204
    assert (await other.get(f"/api/media/{a}")).status_code == 404
    assert (await other.get(f"/api/people/{root}")).json()["avatar_url"] is None


async def test_reject_discards_files(admin: AsyncClient, member: AsyncClient) -> None:  # noqa: F811
    mid = await uploaded(member)
    req = (
        await member.post(
            "/api/requests",
            json={"kind": "media_upload", "payload": {"items": [{"media_id": mid}]}},
        )
    ).json()
    res = await admin.post(f"/api/admin/requests/{req['id']}/reject", json={"note": "Ảnh mờ quá"})
    assert res.status_code == 200, res.text
    async with SessionLocal() as db:
        assert (await db.get(Media, uuid.UUID(mid))).status == MediaStatus.REJECTED
        # Worker xoá file sau thời hạn
        await db.execute(
            update(Media)
            .where(Media.id == uuid.UUID(mid))
            .values(created_at=utcnow() - timedelta(days=8))
        )
        await db.commit()
    assert await cleanup_media() == 1
    assert not storage.local_path(f"m/{mid}/full.webp").exists()
    async with SessionLocal() as db:
        assert await db.get(Media, uuid.UUID(mid)) is None


async def test_duplicate_image_warning(admin: AsyncClient, member: AsyncClient) -> None:  # noqa: F811
    same = jpeg_with_gps("green")
    first = await uploaded(admin, same)
    res = await admin.post(
        "/api/requests", json={"kind": "media_upload", "payload": {"items": [{"media_id": first}]}}
    )
    assert res.status_code == 201, res.text
    dup = await uploaded(member, same)
    body = {"kind": "media_upload", "payload": {"items": [{"media_id": dup}]}}
    res = await member.post("/api/requests", json=body)
    assert res.status_code == 409
    assert [i["code"] for i in res.json()["detail"]["issues"]] == ["media_duplicate"]
    res = await member.post("/api/requests", json={**body, "note": "Ảnh này rõ hơn"})
    assert res.status_code == 201


async def test_post_with_cover_and_attachments(
    admin: AsyncClient,  # noqa: F811
    member: AsyncClient,
    other: AsyncClient,
) -> None:
    cover = await uploaded(member)
    pic = await uploaded(member, jpeg_with_gps("yellow"))
    doc = await uploaded(member, PDF_OK, ct="application/pdf", name="danh sách.pdf")
    payload = {**POST, "cover_media_id": cover, "media_ids": [pic, doc]}
    res = await member.post("/api/requests", json={"kind": "post_create", "payload": payload})
    assert res.status_code == 201, res.text
    req = res.json()
    res = await admin.post(f"/api/admin/requests/{req['id']}/approve", json={})
    assert res.status_code == 200, res.text

    item = (await other.get("/api/posts")).json()["items"][0]
    assert item["cover_url"] == f"/api/media/{cover}/file"
    full = (await other.get(f"/api/posts/{item['id']}")).json()
    assert [m["id"] for m in full["media"]] == [pic, doc]
    assert full["media"][1]["kind"] == "document"
    res = await other.get(full["media"][1]["file_url"])
    assert res.status_code == 302
    dl = await other.get(res.headers["location"])
    assert "attachment" in dl.headers["content-disposition"]
    assert "UTF-8''danh%20s%C3%A1ch.pdf" in dl.headers["content-disposition"]

    # PDF không làm ảnh bìa được
    bad = {**POST, "cover_media_id": doc}
    res = await admin.post("/api/requests", json={"kind": "post_create", "payload": bad})
    assert res.status_code == 409


async def test_admin_direct_post_with_media(admin: AsyncClient, other: AsyncClient) -> None:  # noqa: F811
    pic = await uploaded(admin)
    body = {**POST, "media_ids": [pic], "publish": True, "notify": False}
    res = await admin.post("/api/admin/posts", json=body)
    assert res.status_code == 201, res.text
    assert res.json()["media"][0]["id"] == pic
    assert (await other.get(f"/api/media/{pic}")).json()["status"] == "approved"
    # Sửa: bỏ đính kèm
    res = await admin.put(f"/api/admin/posts/{res.json()['id']}", json={**body, "media_ids": []})
    assert res.json()["media"] == []
    # File chưa tồn tại → 422
    res = await admin.post("/api/admin/posts", json={**body, "media_ids": [str(uuid.uuid4())]})
    assert res.status_code == 422
