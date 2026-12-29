from datetime import datetime, timezone
from uuid import UUID

import pytest
import pytest_asyncio
from httpx import AsyncClient

from app.models import Case, FoundItem, FoundReport

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture(autouse=True)
async def found_item_tables(session_factory) -> None:
    async with session_factory() as session:
        connection = await session.connection()
        for table in (Case.__table__, FoundItem.__table__, FoundReport.__table__):
            await connection.run_sync(
                lambda conn, current=table: current.create(conn, checkfirst=True)
            )
        await session.commit()


async def _login(client: AsyncClient, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login", json={"username": username, "password": password}
    )
    assert response.status_code == 200


async def test_agent_creates_report_with_unique_tracking_code_and_private_marker(
    client: AsyncClient, accounts_and_trips: dict[str, UUID]
) -> None:
    await _login(client, "agent-a", "agent-a-password")
    response = await client.post(
        "/api/v1/found-items",
        json={
            "vehicle_id": str(accounts_and_trips["shared_vehicle_id"]),
            "item_type": "bag",
            "description": "Black travel bag",
            "location": "Rear seat",
            "private_marker": "Small red ribbon inside",
            "found_at": "2026-12-29T10:00:00Z",
        },
    )
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["found_report"]["tracking_code"].startswith("F-")
    assert data["found_report"]["found_item_id"] == data["found_item_id"]
    assert data["found_item_id"]


async def test_search_filter_update_and_matching_explanation(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            assigned_agent_id=accounts_and_trips["agent_id"],
            item_type="bag",
            description="Black canvas bag with red ribbon",
        )
        session.add(case)
        await session.flush()
        item = FoundItem(
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="bag",
            description="Black canvas bag",
            location="Rear seat",
            private_marker="Red ribbon in inner pocket",
            status="free",
            found_at=datetime.now(timezone.utc),
        )
        session.add(item)
        await session.flush()
        report = FoundReport(
            tracking_code="F-912345",
            found_item_id=item.id,
            vehicle_id=item.vehicle_id,
            item_type=item.item_type,
            description=item.description,
            location=item.location,
            found_at=item.found_at,
            status="active",
        )
        session.add(report)
        case_id, item_id = case.id, item.id

    await _login(client, "agent-a", "agent-a-password")
    searched = await client.get("/api/v1/found-items", params={"q": "F-912345", "item_type": "bag"})
    assert searched.status_code == 200
    assert searched.json()["total"] == 1
    assert searched.json()["items"][0]["private_marker"] == "Red ribbon in inner pocket"

    updated = await client.patch(
        f"/api/v1/found-items/{item_id}",
        json={"description": "Blue backpack", "location": "Front seat"},
    )
    assert updated.status_code == 200
    assert updated.json()["description"] == "Blue backpack"
    assert updated.json()["reports"][0]["description"] == "Blue backpack"
    assert updated.json()["reports"][0]["location"] == "Front seat"
    report_id = updated.json()["reports"][0]["id"]
    report_update = await client.patch(
        f"/api/v1/found-reports/{report_id}",
        json={"description": "Blue canvas backpack"},
    )
    assert report_update.status_code == 200
    assert report_update.json()["tracking_code"] == "F-912345"
    report_search = await client.get(
        "/api/v1/found-reports", params={"q": "Blue canvas backpack"}
    )
    assert report_search.status_code == 200
    assert report_search.json()["total"] == 1

    matches = await client.get(f"/api/v1/cases/{case_id}/matches")
    assert matches.status_code == 200
    assert matches.json()["total"] == 1
    assert matches.json()["items"][0]["reasons"]


async def test_passenger_cannot_read_support_found_items(
    client: AsyncClient, accounts_and_trips: dict[str, UUID],
) -> None:
    await _login(client, "passenger-a", "passenger-a-password")
    response = await client.get("/api/v1/found-items")
    assert response.status_code == 403
