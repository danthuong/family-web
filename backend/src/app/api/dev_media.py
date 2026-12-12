"""Kho file local cho dev/test (thay cho R2 khi chưa cấu hình). Ở production luôn trả 404.

URL do backend ký bằng HMAC (xem services/storage.py) — chữ ký chính là quyền truy cập,
giống URL ký của R2, nên các route này không cần phiên đăng nhập.
"""

import asyncio

from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import FileResponse

from app.services import storage
from app.services.r2 import content_disposition

router = APIRouter(prefix="/dev-media", tags=["dev"], include_in_schema=False)


def _check(op: str, key: str, request: Request) -> dict[str, str]:
    params = dict(request.query_params)
    if not storage.use_local() or params.get("op") != op:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    if not storage.local_params_valid(op, key, params):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Liên kết đã hết hạn.")
    return params


@router.put("/{key:path}")
async def dev_put(key: str, request: Request) -> Response:
    params = _check("put", key, request)
    if request.headers.get("content-type") != params["ct"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Sai loại file.")
    expected = int(params["size"])
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > expected:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Sai dung lượng file.")
    if len(data) != expected:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Sai dung lượng file.")
    await asyncio.to_thread(storage.write_local, key, bytes(data))
    return Response(status_code=status.HTTP_200_OK)


@router.get("/{key:path}")
async def dev_get(key: str, request: Request) -> FileResponse:
    params = _check("get", key, request)
    path = storage.local_path(key)
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    headers = {"Cache-Control": "private, max-age=600"}
    if params.get("dl"):
        headers["Content-Disposition"] = content_disposition(params["dl"])
    return FileResponse(path, media_type=params.get("ct") or None, headers=headers)
