"""Turnstile: tắt khi không có secret; bật thì bắt buộc token hợp lệ."""

import pytest
from httpx import AsyncClient

from app.core.config import get_settings
from app.services import turnstile


@pytest.fixture
def enabled(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(get_settings(), "turnstile_secret_key", "secret-test")
    calls: list[tuple[str, str | None]] = []

    def fake(secret: str, token: str, ip: str | None) -> dict:
        calls.append((token, ip))
        return {"success": token == "good-token"}

    monkeypatch.setattr(turnstile, "_siteverify", fake)
    return calls


async def test_off_by_default(client: AsyncClient) -> None:
    res = await client.post("/api/auth/forgot-password", json={"email": "x@example.com"})
    assert res.status_code == 202


async def test_required_when_enabled(client: AsyncClient, enabled: list) -> None:
    body = {"email": "nobody@example.com", "password": "Sai-mat-khau-123"}
    res = await client.post("/api/auth/login", json=body)
    assert res.status_code == 400 and "máy" in res.json()["detail"]
    res = await client.post("/api/auth/login", json=body, headers={"X-Turnstile-Token": "bad"})
    assert res.status_code == 400
    res = await client.post(
        "/api/auth/login", json=body, headers={"X-Turnstile-Token": "good-token"}
    )
    assert res.status_code == 401  # qua được Turnstile, sai mật khẩu
    res = await client.post(
        "/api/auth/forgot-password",
        json={"email": "x@example.com"},
        headers={"X-Turnstile-Token": "good-token"},
    )
    assert res.status_code == 202
    reg = {"email": "moi@example.com", "password": "Mat-khau-dai-2026", "full_name": "Người Mới"}
    assert (await client.post("/api/auth/register", json=reg)).status_code == 400
    assert [t for t, _ in enabled] == ["bad", "good-token", "good-token"]


async def test_cloudflare_down_blocks(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "turnstile_secret_key", "secret-test")

    def boom(*a: object) -> dict:
        raise TimeoutError

    monkeypatch.setattr(turnstile, "_siteverify", boom)
    res = await client.post(
        "/api/auth/forgot-password",
        json={"email": "x@example.com"},
        headers={"X-Turnstile-Token": "t"},
    )
    assert res.status_code == 400
