from httpx import AsyncClient

from app.cli import create_admin
from tests.conftest import STRONG_PASSWORD, login


async def test_create_admin_can_login(client: AsyncClient) -> None:
    await create_admin("admin@example.com", "Trưởng Họ", STRONG_PASSWORD)
    assert await login(client, "admin@example.com") == 200
    me = (await client.get("/api/auth/me")).json()
    assert me["role"] == "admin" and me["is_member"] is True
