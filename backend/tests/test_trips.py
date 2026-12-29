from uuid import UUID

import pytest
from httpx import AsyncClient


pytestmark = pytest.mark.asyncio


async def login_as(client: AsyncClient, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200


async def test_trip_list_is_owned_and_paginated(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")

    first_page = await client.get(
        "/api/v1/trips",
        params={"page": 1, "page_size": 1},
    )
    second_page = await client.get(
        "/api/v1/trips",
        params={"page": 2, "page_size": 1},
    )

    assert first_page.status_code == 200
    assert first_page.json()["total"] == 2
    assert first_page.json()["page"] == 1
    assert first_page.json()["page_size"] == 1
    assert len(first_page.json()["items"]) == 1
    first_item = first_page.json()["items"][0]
    assert first_item["id"] == str(
        accounts_and_trips["passenger_a_other_trip_id"]
    )
    assert first_item["vehicle"]["model"] == "Hatchback"
    assert first_item["vehicle"]["plate_number"] == "TEST-OTHER"
    assert first_item["driver_name"] == "Driver Other"
    assert "vehicle_model" not in first_item
    assert second_page.status_code == 200
    assert second_page.json()["items"][0]["id"] == str(
        accounts_and_trips["passenger_a_shared_trip_id"]
    )


async def test_passenger_can_read_own_trip(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")

    response = await client.get(
        f"/api/v1/trips/{accounts_and_trips['passenger_a_shared_trip_id']}",
    )

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(accounts_and_trips["passenger_a_shared_trip_id"])
    assert body["vehicle"] == {
        "id": str(accounts_and_trips["shared_vehicle_id"]),
        "model": "Sedan",
        "plate_number": "TEST-SHARED",
    }
    assert body["driver_name"] == "Driver Shared"
    assert body["ended_at"] is None


async def test_passenger_cannot_read_another_passengers_trip(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")

    response = await client.get(
        f"/api/v1/trips/{accounts_and_trips['passenger_b_shared_trip_id']}",
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "TRIP_NOT_FOUND"


async def test_missing_trip_returns_not_found(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")

    response = await client.get(
        "/api/v1/trips/00000000-0000-0000-0000-000000000000",
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "TRIP_NOT_FOUND"


async def test_agent_cannot_access_passenger_trip_routes(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": "agent-a", "password": "agent-a-password"},
    )
    assert response.status_code == 200
    list_response = await client.get(
        "/api/v1/trips",
    )
    detail_response = await client.get(
        f"/api/v1/trips/{accounts_and_trips['passenger_a_shared_trip_id']}",
    )

    assert list_response.status_code == 403
    assert detail_response.status_code == 403


async def test_trip_routes_reject_missing_token(client: AsyncClient) -> None:
    list_response = await client.get("/api/v1/trips")
    detail_response = await client.get("/api/v1/trips/00000000-0000-0000-0000-000000000000")

    assert list_response.status_code == 401
    assert detail_response.status_code == 401
