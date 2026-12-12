"""Cloudflare R2 qua API tương thích S3. Bucket luôn private; mọi truy cập qua URL ký ngắn hạn."""

import asyncio
from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config

from app.core.config import get_settings

PUT_TTL = 300  # 5 phút để upload
GET_TTL = 600  # 10 phút để xem


def configured() -> bool:
    s = get_settings()
    return bool(s.r2_account_id and s.r2_access_key_id and s.r2_secret_access_key)


@lru_cache
def _client() -> Any:
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=f"https://{s.r2_account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=s.r2_access_key_id,
        aws_secret_access_key=s.r2_secret_access_key,
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
    )


def _bucket() -> str:
    return get_settings().r2_bucket


def content_disposition(name: str) -> str:
    """attachment + tên file UTF-8 (RFC 6266/5987), có bản ASCII dự phòng."""
    import unicodedata
    from urllib.parse import quote

    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    ascii_name = "".join(c for c in ascii_name if c.isalnum() or c in " ._-").strip() or "tep"
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name, safe='')}"


def presign_put(key: str, content_type: str, size: int) -> str:
    """URL upload: ký kèm Content-Type và Content-Length → không đổi được loại/dung lượng file."""
    return _client().generate_presigned_url(
        "put_object",
        Params={
            "Bucket": _bucket(),
            "Key": key,
            "ContentType": content_type,
            "ContentLength": size,
        },
        ExpiresIn=PUT_TTL,
    )


def presign_get(key: str, *, download_name: str | None = None) -> str:
    params: dict[str, Any] = {"Bucket": _bucket(), "Key": key}
    if download_name:
        params["ResponseContentDisposition"] = content_disposition(download_name)
    return _client().generate_presigned_url("get_object", Params=params, ExpiresIn=GET_TTL)


async def head(key: str) -> dict[str, Any] | None:
    def _head() -> dict[str, Any] | None:
        try:
            return _client().head_object(Bucket=_bucket(), Key=key)
        except _client().exceptions.ClientError:
            return None

    return await asyncio.to_thread(_head)


async def get_bytes(key: str, max_bytes: int) -> bytes:
    def _get() -> bytes:
        obj = _client().get_object(Bucket=_bucket(), Key=key)
        data = obj["Body"].read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("object too large")
        return data

    return await asyncio.to_thread(_get)


async def put_bytes(key: str, data: bytes, content_type: str) -> None:
    await asyncio.to_thread(
        _client().put_object, Bucket=_bucket(), Key=key, Body=data, ContentType=content_type
    )


async def delete(*keys: str) -> None:
    keys_ = [k for k in keys if k]
    if not keys_:
        return
    await asyncio.to_thread(
        _client().delete_objects,
        Bucket=_bucket(),
        Delete={"Objects": [{"Key": k} for k in keys_], "Quiet": True},
    )
