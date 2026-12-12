"""Kho file: Cloudflare R2 ở production, thư mục local khi dev/test chưa cấu hình R2.

Cả hai cùng một cách dùng: upload/xem qua URL ký ngắn hạn, bucket không bao giờ công khai.
Kho local chỉ bật khi ENV khác `prod`. Ở production thiếu R2 thì upload báo lỗi.
"""

import asyncio
import hashlib
import hmac
import re
import time
from pathlib import Path
from urllib.parse import urlencode

from app.core.config import get_settings
from app.services import r2

PUT_TTL = r2.PUT_TTL
GET_TTL = r2.GET_TTL
LOCAL_PREFIX = "/api/dev-media/"
# Khoá chỉ do backend tạo: q/<uuid> hoặc m/<uuid>/<tên>.<đuôi>. Chặn mọi kiểu ../
KEY_RE = re.compile(r"^(q/[0-9a-f-]{36}|m/[0-9a-f-]{36}/[a-z]+\.(webp|pdf))$")


class StorageUnavailable(Exception):
    pass


def use_local() -> bool:
    return not r2.configured() and not get_settings().is_prod


def enabled() -> bool:
    return r2.configured() or use_local()


def _require() -> None:
    if not enabled():
        raise StorageUnavailable("Chưa cấu hình kho ảnh (R2).")


# ---------- kho local (dev) ----------


def _root() -> Path:
    return Path(get_settings().local_media_dir).resolve()


def local_path(key: str) -> Path:
    if not KEY_RE.match(key):
        raise ValueError("invalid key")
    return _root() / key


def _sign(*parts: str) -> str:
    secret = hashlib.sha256(b"giapha-dev-media:" + get_settings().secret_key.encode()).digest()
    return hmac.new(secret, "\n".join(parts).encode(), hashlib.sha256).hexdigest()


def local_params_valid(op: str, key: str, params: dict[str, str]) -> bool:
    try:
        exp = int(params.get("exp", "0"))
    except ValueError:
        return False
    if exp < time.time() or not KEY_RE.match(key):
        return False
    want = _sign(
        op, key, str(exp), params.get("ct", ""), params.get("size", ""), params.get("dl", "")
    )
    return hmac.compare_digest(want, params.get("sig", ""))


def _local_url(op: str, key: str, ttl: int, ct: str = "", size: str = "", dl: str = "") -> str:
    exp = str(int(time.time()) + ttl)
    sig = _sign(op, key, exp, ct, size, dl)
    query = {"op": op, "exp": exp, "ct": ct, "size": size, "dl": dl, "sig": sig}
    return LOCAL_PREFIX + key + "?" + urlencode(query)


# ---------- API chung ----------


def presign_put(key: str, content_type: str, size: int) -> str:
    _require()
    if use_local():
        return _local_url("put", key, PUT_TTL, ct=content_type, size=str(size))
    return r2.presign_put(key, content_type, size)


def presign_get(key: str, *, content_type: str = "", download_name: str | None = None) -> str:
    _require()
    if use_local():
        return _local_url("get", key, GET_TTL, ct=content_type, dl=download_name or "")
    return r2.presign_get(key, download_name=download_name)


async def head_size(key: str) -> int | None:
    _require()
    if use_local():
        path = local_path(key)
        return path.stat().st_size if path.is_file() else None
    meta = await r2.head(key)
    return int(meta["ContentLength"]) if meta else None


async def get_bytes(key: str, max_bytes: int) -> bytes:
    _require()
    if use_local():
        data = await asyncio.to_thread(local_path(key).read_bytes)
        if len(data) > max_bytes:
            raise ValueError("object too large")
        return data
    return await r2.get_bytes(key, max_bytes)


async def put_bytes(key: str, data: bytes, content_type: str) -> None:
    _require()
    if use_local():
        await asyncio.to_thread(write_local, key, data)
        return
    await r2.put_bytes(key, data, content_type)


def write_local(key: str, data: bytes) -> None:
    path = local_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


async def delete(*keys: str | None) -> None:
    keys_ = [k for k in keys if k]
    if not keys_ or not enabled():
        return
    if use_local():
        for k in keys_:
            local_path(k).unlink(missing_ok=True)
        return
    await r2.delete(*keys_)
