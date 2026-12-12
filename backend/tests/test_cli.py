from httpx import AsyncClient

from app.cli import create_admin
from tests.conftest import STRONG_PASSWORD, login


async def test_create_admin_can_login(client: AsyncClient) -> None:
    await create_admin("admin@example.com", "Trưởng Họ", STRONG_PASSWORD)
    assert await login(client, "admin@example.com") == 200
    me = (await client.get("/api/auth/me")).json()
    assert me["role"] == "admin" and me["is_member"] is True


async def test_reset_2fa_cli() -> None:
    from sqlalchemy import select

    from app.cli import reset_2fa
    from app.db.session import SessionLocal
    from app.models import User
    from tests.conftest import enable_test_totp

    await create_admin("mat-dt@example.com", "Mất Điện Thoại", STRONG_PASSWORD)
    await enable_test_totp("mat-dt@example.com")
    assert await reset_2fa("mat-dt@example.com") is True
    assert await reset_2fa("khong-co@example.com") is False
    async with SessionLocal() as db:
        u = (await db.execute(select(User).where(User.email == "mat-dt@example.com"))).scalar_one()
        assert u.totp_enabled_at is None and u.totp_secret_enc is None
