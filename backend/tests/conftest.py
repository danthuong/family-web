import asyncio
import os
from collections.abc import AsyncIterator
from typing import Any

# Phải đặt trước khi import app (settings được cache).
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+asyncpg://giapha:giapha@localhost:5434/giapha_test"
)
os.environ["ENV"] = "test"
os.environ["DATABASE_URL"] = TEST_DB_URL

import asyncpg  # noqa: E402
import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import select, text, update  # noqa: E402

from app.db.base import Base, utcnow  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Job, User  # noqa: E402
from app.models.enums import UserRole, UserStatus  # noqa: E402

STRONG_PASSWORD = "cay-gia-pha-xanh-tot"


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
) -> None:
    await register(client, email)
    async with SessionLocal() as db:
        await db.execute(
            update(User)
            .where(User.email == email)
            .values(email_verified_at=utcnow() if verified else None, status=status, role=role)
        )
        await db.commit()


async def login(client: AsyncClient, email: str, password: str = STRONG_PASSWORD) -> int:
    res = await client.post("/api/auth/login", json={"email": email, "password": password})
    return res.status_code
