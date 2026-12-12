import asyncio
import os
import tempfile
import time
from collections.abc import AsyncIterator
from typing import Any

# Phải đặt trước khi import app (settings được cache).
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+asyncpg://giapha:giapha@localhost:5434/giapha_test"
)
os.environ["ENV"] = "test"
os.environ["DATABASE_URL"] = TEST_DB_URL
# Test không bao giờ chạm R2 thật: dùng kho file local trong thư mục tạm.
for _k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
    os.environ[_k] = ""
os.environ["LOCAL_MEDIA_DIR"] = os.path.join(
    tempfile.gettempdir(), f"giapha-test-media-{os.getpid()}"
)

import asyncpg  # noqa: E402
import pyotp  # noqa: E402
import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import select, text, update  # noqa: E402

from app.core.crypto import encrypt  # noqa: E402
from app.db.base import Base, utcnow  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Job, User  # noqa: E402
from app.models.enums import UserRole, UserStatus  # noqa: E402

STRONG_PASSWORD = "cay-gia-pha-xanh-tot"
TEST_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"


@pytest.fixture(scope="session", autouse=True)
def _database() -> None:
    async def ensure_db() -> None:
        plain = TEST_DB_URL.replace("postgresql+asyncpg", "postgresql")
        base, name = plain.rsplit("/", 1)
        conn = await asyncpg.connect(f"{base}/postgres")
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", name):
            await conn.execute(f'CREATE DATABASE "{name}"')
        await conn.close()

    asyncio.run(ensure_db())
    cfg = Config("alembic.ini")
    command.downgrade(cfg, "base")  # kiểm tra luôn migration chạy xuống được
    command.upgrade(cfg, "head")


@pytest.fixture(autouse=True)
async def _clean_db() -> None:
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        # Tắt trigger (kể cả trigger chặn xoá audit_log) chỉ trong transaction dọn dẹp này.
        await conn.execute(text("SET LOCAL session_replication_role = replica"))
        await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        headers={"X-CSRF-Protection": "1"},
    ) as c:
        yield c


async def last_email(to: str, template: str | None = None) -> dict[str, Any] | None:
    async with SessionLocal() as db:
        stmt = select(Job).where(Job.kind == "send_email").order_by(Job.id.desc())
        for job in (await db.execute(stmt)).scalars():
            if job.payload["to"] == to and (
                template is None or job.payload["template"] == template
            ):
                return job.payload
    return None


async def register(client: AsyncClient, email: str, name: str = "Nguyễn Văn Thử") -> None:
    res = await client.post(
        "/api/auth/register", json={"email": email, "password": STRONG_PASSWORD, "full_name": name}
    )
    assert res.status_code == 202, res.text


async def make_user(
    client: AsyncClient,
    email: str,
    *,
    verified: bool = True,
    status: UserStatus = UserStatus.ACTIVE,
    role: UserRole = UserRole.MEMBER,
    totp: bool | None = None,
) -> None:
    """Tạo tài khoản. Admin mặc định đã bật 2FA (bắt buộc), dùng TEST_TOTP_SECRET."""
    await register(client, email)
    with_totp = (role == UserRole.ADMIN) if totp is None else totp
    async with SessionLocal() as db:
        await db.execute(
            update(User)
            .where(User.email == email)
            .values(
                email_verified_at=utcnow() if verified else None,
                status=status,
                role=role,
                totp_secret_enc=encrypt(TEST_TOTP_SECRET) if with_totp else None,
                totp_enabled_at=utcnow() if with_totp else None,
            )
        )
        await db.commit()


async def enable_test_totp(*emails: str) -> None:
    """Bật 2FA (secret cố định) cho tài khoản đã có, ví dụ admin tạo bằng CLI."""
    async with SessionLocal() as db:
        await db.execute(
            update(User)
            .where(User.email.in_(emails))
            .values(totp_secret_enc=encrypt(TEST_TOTP_SECRET), totp_enabled_at=utcnow())
        )
        await db.commit()


def totp_now(offset_steps: int = 0) -> str:
    return pyotp.TOTP(TEST_TOTP_SECRET).at(time.time() + offset_steps * 30)


async def login(client: AsyncClient, email: str, password: str = STRONG_PASSWORD) -> int:
    """Đăng nhập; nếu cần mã 2FA thì tự nhập mã hiện tại."""
    res = await client.post("/api/auth/login", json={"email": email, "password": password})
    if res.status_code == 200 and res.json().get("mfa_required"):
        # Test đăng nhập nhiều lần trong cùng 30 giây → bỏ chặn "dùng lại mã" cho tiện.
        async with SessionLocal() as db:
            await db.execute(update(User).where(User.email == email).values(totp_last_step=None))
            await db.commit()
        res = await client.post(
            "/api/auth/login/mfa",
            json={"mfa_token": res.json()["mfa_token"], "code": totp_now()},
        )
    return res.status_code
