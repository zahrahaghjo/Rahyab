from datetime import datetime, timedelta, timezone
from uuid import UUID

import pytest
from httpx import AsyncClient, Response
from jose import jwt

from app.core.config import settings


pytestmark = pytest.mark.asyncio


async def login(client: AsyncClient, username: str, password: str) -> Response:
    return await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )


async def test_login_sets_http_only_cookie_and_returns_safe_user(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    response = await login(client, "passenger-a", "passenger-a-password")

    assert response.status_code == 200
    body = response.json()
    assert body["expires_in"] == settings.access_token_expire_seconds
    assert body["user"]["id"] == str(accounts_and_trips["passenger_a_id"])
    assert body["user"]["username"] == "passenger-a"
    assert body["user"]["role"] == "passenger"
    assert "password_hash" not in body["user"]
    assert "access_token" not in body
    cookie_header = response.headers["set-cookie"].lower()
    assert f"{settings.auth_cookie_name}=" in cookie_header
    assert "httponly" in cookie_header
    assert "samesite=lax" in cookie_header
    assert "path=/api/v1" in cookie_header

    me_response = await client.get("/api/v1/auth/me")
    assert me_response.status_code == 200
    assert me_response.json() == body["user"]

    loopback_response = await client.post(
        "/api/v1/auth/login",
        json={"username": "passenger-a", "password": "passenger-a-password"},
        headers={"Origin": "http://127.0.0.1:5173"},
    )
    assert loopback_response.status_code == 200


async def test_login_rejects_incorrect_credentials(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    response = await login(client, "passenger-a", "wrong-password")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"


async def test_me_requires_valid_unexpired_token(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    missing_token_response = await client.get("/api/v1/auth/me")
    expired_token = jwt.encode(
        {
            "sub": str(accounts_and_trips["passenger_a_id"]),
            "exp": datetime.now(timezone.utc) - timedelta(seconds=1),
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    client.cookies.set(settings.auth_cookie_name, expired_token, path="/api/v1")
    expired_token_response = await client.get("/api/v1/auth/me")

    assert missing_token_response.status_code == 401
    assert expired_token_response.status_code == 401


async def test_logout_clears_cookie_and_returns_no_content(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login(client, "passenger-a", "passenger-a-password")
    logout_response = await client.post("/api/v1/auth/logout")
    me_response = await client.get("/api/v1/auth/me")

    assert logout_response.status_code == 204
    assert "max-age=0" in logout_response.headers["set-cookie"].lower()
    assert me_response.status_code == 401


async def test_login_rejects_untrusted_origin(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": "passenger-a", "password": "passenger-a-password"},
        headers={"Origin": "https://untrusted.example"},
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "CSRF_VALIDATION_FAILED"
