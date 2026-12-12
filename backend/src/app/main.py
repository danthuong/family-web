from fastapi import APIRouter, Depends, FastAPI

from app.api import (
    admin_misc,
    admin_requests,
    admin_users,
    auth,
    clan,
    notifications,
    people,
    posts,
    requests,
)
from app.api.deps import require_admin, require_member
from app.core.config import get_settings
from app.core.middleware import BodySizeLimitMiddleware, CSRFMiddleware, SecurityHeadersMiddleware


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Gia phả API",
        version="0.1.0",
        # Không lộ tài liệu API ở production.
        docs_url=None if settings.is_prod else "/api/docs",
        redoc_url=None,
        openapi_url=None if settings.is_prod else "/api/openapi.json",
    )

    # Thứ tự: middleware thêm sau chạy trước.
    app.add_middleware(CSRFMiddleware, settings=settings)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)
    app.add_middleware(SecurityHeadersMiddleware, settings=settings)

    api = APIRouter(prefix="/api")

    @api.get("/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    # Công khai / chỉ cần đăng nhập: chỉ nhóm xác thực.
    api.include_router(auth.router)

    # MẶC ĐỊNH TỪ CHỐI: mọi router dữ liệu phải nằm dưới một trong hai nhóm này.
    member = APIRouter(dependencies=[Depends(require_member)])
    member.include_router(clan.router)
    member.include_router(notifications.router)
    member.include_router(people.router)
    member.include_router(posts.router)
    member.include_router(requests.router)
    admin = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])
    admin.include_router(admin_users.router)
    admin.include_router(admin_requests.router)
    admin.include_router(admin_misc.router)
    admin.include_router(posts.admin_router)

    api.include_router(member)
    api.include_router(admin)
    app.include_router(api)
    return app


app = create_app()
