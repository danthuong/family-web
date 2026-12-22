"""Thông báo đẩy (Web Push): hiện thẳng trên điện thoại/máy tính, kể cả khi không mở web.

Thành viên bấm "Bật thông báo" → trình duyệt cấp một địa chỉ nhận (endpoint) của Google/Apple/
Mozilla/Microsoft → lưu vào push_subscriptions. Khi có bản tin mới, worker gửi tới các địa chỉ đó.
Nội dung được mã hoá đầu cuối: dịch vụ trung gian không đọc được.
"""

import asyncio
import base64
import json
import logging
import uuid
from datetime import timedelta
from email.utils import parseaddr
from functools import lru_cache
from typing import Any, Literal
from urllib.parse import urlsplit

import requests
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid02
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import PushSubscription, User, UserSession
from app.models.enums import UserStatus
from app.services.jobs import enqueue

log = logging.getLogger("push")

JOB_KIND = "send_push"
MAX_DEVICES = 10  # mỗi tài khoản
BATCH = 100  # số thiết bị mỗi job
CONCURRENCY = 10
MAX_TRIES = 3
TTL = 3 * 86400  # máy đang tắt: dịch vụ giữ thông báo tối đa 3 ngày

# Worker sẽ gửi request tới địa chỉ do trình duyệt đưa lên → chỉ nhận đúng các dịch vụ push thật,
# nếu không kẻ xấu mượn được máy chủ để gọi vào mạng nội bộ (SSRF).
_HOSTS = frozenset({"fcm.googleapis.com", "web.push.apple.com"})
_HOST_SUFFIXES = (".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com")

Result = Literal["ok", "gone", "retry", "failed"]


def endpoint_allowed(endpoint: str) -> bool:
    try:
        url = urlsplit(endpoint)
        port = url.port
    except ValueError:
        return False
    host = url.hostname or ""
    return (
        url.scheme == "https"
        and port in (None, 443)
        and not (url.username or url.password)
        and (host in _HOSTS or host.endswith(_HOST_SUFFIXES))
    )


@lru_cache(maxsize=2)
def _vapid(private_key: str) -> Vapid02:
    return Vapid02.from_string(private_key)


def public_key() -> str | None:
    """Khoá công khai cho trình duyệt; None nếu chưa cấu hình VAPID_PRIVATE_KEY (tính năng tắt)."""
    private = get_settings().vapid_private_key
    if not private:
        return None
    raw = _vapid(private).public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def new_private_key() -> str:
    vapid = Vapid02()
    vapid.generate_keys()
    number = vapid.private_key.private_numbers().private_value
    return base64.urlsafe_b64encode(number.to_bytes(32, "big")).rstrip(b"=").decode()


async def save(
    db: AsyncSession,
    session: UserSession,
    *,
    endpoint: str,
    p256dh: str,
    auth: str,
    user_agent: str | None,
) -> None:
    values = {
        "user_id": session.user_id,
        "session_id": session.id,
        "p256dh": p256dh,
        "auth": auth,
        "user_agent": (user_agent or "")[:400] or None,
        "created_at": utcnow(),
    }
    stmt = insert(PushSubscription).values(id=uuid.uuid4(), endpoint=endpoint, **values)
    # Cùng trình duyệt bật lại (hoặc người khác đăng nhập máy đó) → cập nhật, không nhân đôi.
    await db.execute(stmt.on_conflict_do_update(index_elements=["endpoint"], set_=values))
    extra = (
        select(PushSubscription.id)
        .where(PushSubscription.user_id == session.user_id)
        .order_by(PushSubscription.created_at.desc())
        .offset(MAX_DEVICES)
    )
    await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(extra)))


def message(title: str, body: str, url: str, tag: str) -> dict[str, str]:
    """`tag`: thông báo cùng tag thay thế nhau trên máy, nên lỡ gửi hai lần cũng chỉ hiện một."""
    return {"title": title[:120], "body": body[:240], "url": url, "tag": tag}


def _enqueue(db: AsyncSession, ids: list[uuid.UUID], msg: dict[str, str], attempt: int = 1) -> None:
    run_at = utcnow() + timedelta(minutes=2 * (attempt - 1))
    for i in range(0, len(ids), BATCH):
        payload = {"ids": [str(x) for x in ids[i : i + BATCH]], "message": msg, "attempt": attempt}
        enqueue(db, JOB_KIND, payload, run_at)


async def to_members(db: AsyncSession, msg: dict[str, str], *, exclude: uuid.UUID) -> None:
    """Gửi tới mọi thiết bị đã bật của các thành viên, trừ người vừa đăng."""
    if public_key() is None:
        return
    stmt = (
        select(PushSubscription.id)
        .join(User, User.id == PushSubscription.user_id)
        .where(User.status == UserStatus.ACTIVE, User.email_verified_at.is_not(None))
        .where(User.id != exclude)
    )
    _enqueue(db, list((await db.execute(stmt)).scalars()), msg)


async def to_user(db: AsyncSession, user_id: uuid.UUID, msg: dict[str, str]) -> None:
    if public_key() is None:
        return
    stmt = select(PushSubscription.id).where(PushSubscription.user_id == user_id)
    _enqueue(db, list((await db.execute(stmt)).scalars()), msg)


async def to_device(db: AsyncSession, user: User, endpoint: str, msg: dict[str, str]) -> bool:
    stmt = select(PushSubscription.id).where(
        PushSubscription.user_id == user.id, PushSubscription.endpoint == endpoint
    )
    found = (await db.execute(stmt)).scalar_one_or_none()
    if found is None or public_key() is None:
        return False
    _enqueue(db, [found], msg)
    return True


# ---------- Worker ----------


class _NoRedirect(requests.Session):
    """Không đi theo chuyển hướng: địa chỉ đích đã được kiểm tra phải là địa chỉ thật sự gọi tới."""

    def request(self, *args: Any, **kwargs: Any) -> requests.Response:
        kwargs["allow_redirects"] = False
        return super().request(*args, **kwargs)


def _send_one(sub: PushSubscription, data: str) -> Result:
    if not endpoint_allowed(sub.endpoint):
        return "gone"
    settings = get_settings()
    try:
        with _NoRedirect() as session:
            webpush(
                {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
                data=data,
                vapid_private_key=_vapid(settings.vapid_private_key),
                vapid_claims={"sub": f"mailto:{parseaddr(settings.email_from)[1]}"},
                ttl=TTL,
                headers={"Urgency": "high"},
                timeout=10,
                requests_session=session,
            )
    except WebPushException as exc:
        code = exc.response.status_code if exc.response is not None else 0
        if code in (404, 410):  # đã tắt thông báo / gỡ trình duyệt
            return "gone"
        if code == 429 or code >= 500:
            return "retry"
        log.warning("push rejected: %s %s", urlsplit(sub.endpoint).hostname, code)
        return "failed"
    except requests.RequestException:
        return "retry"
    except ValueError:  # khoá của thiết bị không hợp lệ
        return "gone"
    return "ok"


async def send_batch(payload: dict[str, Any]) -> None:
    ids = [uuid.UUID(x) for x in payload["ids"]]
    attempt = int(payload["attempt"])
    async with SessionLocal() as db:
        # Kiểm tra lại quyền lúc gửi: tài khoản có thể vừa bị khoá.
        stmt = (
            select(PushSubscription)
            .join(User, User.id == PushSubscription.user_id)
            .where(PushSubscription.id.in_(ids), User.status == UserStatus.ACTIVE)
        )
        subs = list((await db.execute(stmt)).scalars())
    data = json.dumps(payload["message"], ensure_ascii=False)
    gate = asyncio.Semaphore(CONCURRENCY)

    async def send(sub: PushSubscription) -> Result:
        async with gate:
            return await asyncio.to_thread(_send_one, sub, data)

    results = await asyncio.gather(*(send(s) for s in subs))
    gone = [s.id for s, r in zip(subs, results, strict=True) if r == "gone"]
    retry = [s.id for s, r in zip(subs, results, strict=True) if r == "retry"]
    async with SessionLocal() as db:
        if gone:
            await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
        if retry and attempt < MAX_TRIES:
            _enqueue(db, retry, payload["message"], attempt + 1)  # chỉ gửi lại máy chưa nhận
        await db.commit()
    log.info("push: %d ok, %d gone, %d retry", results.count("ok"), len(gone), len(retry))
