import base64
import binascii
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

from app.schemas.auth import StrictModel
from app.services.push import endpoint_allowed


def _endpoint(value: str) -> str:
    if not endpoint_allowed(value):
        raise ValueError("Trình duyệt này dùng dịch vụ thông báo chưa được hỗ trợ.")
    return value


def _key(size: int):  # type: ignore[no-untyped-def]
    def check(value: str) -> str:
        try:
            raw = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
        except (binascii.Error, ValueError):
            raw = b""
        if len(raw) != size:
            raise ValueError("Khoá không hợp lệ.")
        return value

    return AfterValidator(check)


Endpoint = Annotated[str, Field(max_length=1000), AfterValidator(_endpoint)]


class PushSubscribeIn(StrictModel):
    endpoint: Endpoint
    p256dh: Annotated[str, Field(max_length=100), _key(65)]
    auth: Annotated[str, Field(max_length=40), _key(16)]


class PushEndpointIn(StrictModel):
    endpoint: Endpoint


class PushConfigOut(BaseModel):
    public_key: str | None  # None = máy chủ chưa bật tính năng này
