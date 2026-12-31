from datetime import datetime, timezone
from uuid import UUID

import pytest
from sqlalchemy import func, select

from app.database.base import Base
from app.models import Case, FoundItem, FoundReport

pytestmark = pytest.mark.asyncio


async def _create_all_tables(session_factory) -> None:
    async with session_factory() as session:
        connection = await session.connection()
        await connection.run_sync(Base.metadata.create_all)
        await session.commit()


async def _login(client, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text


async def test_login_treats_sql_syntax_as_a_literal_username(client) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": "' OR '1'='1' --", "password": "anything"},
    )

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"


async def test_case_and_found_item_searches_do_not_execute_sql_input(
    client, session_factory, accounts_and_trips: dict[str, UUID]
) -> None:
    await _create_all_tables(session_factory)
    now = datetime.now(timezone.utc)
    async with session_factory.begin() as session:
        session.add_all(
            [
                Case(
                    passenger_id=accounts_and_trips["passenger_a_id"],
                    trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
                    tracking_code="RY-900101",
                    item_type="bag",
                    description="Existing case row",
                    status="waiting_agent",
                ),
                Case(
                    passenger_id=accounts_and_trips["passenger_b_id"],
                    trip_id=accounts_and_trips["passenger_b_shared_trip_id"],
                    tracking_code="RY-900102",
                    item_type="documents",
                    description="Another existing case row",
                    status="waiting_agent",
                ),
            ]
        )
        item = FoundItem(
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="electronics",
            description="Existing found item row",
            location="rear seat",
            private_marker="blue stitch",
            status="free",
            found_at=now,
        )
        session.add(item)
        await session.flush()
        session.add(
            FoundReport(
                tracking_code="F-900101",
                found_item_id=item.id,
                vehicle_id=item.vehicle_id,
                item_type=item.item_type,
                description=item.description,
                location=item.location,
                found_at=now,
                status="active",
            )
        )

    await _login(client, "agent-a", "agent-a-password")
    payloads = ("' OR '1'='1' --", "' UNION SELECT NULL --")
    for payload in payloads:
        for field in ("q", "item_type"):
            cases = await client.get(
                "/api/v1/cases",
                params={"queue": "waiting", field: payload},
            )
            items = await client.get("/api/v1/found-items", params={field: payload})
            reports = await client.get("/api/v1/found-reports", params={field: payload})

            assert cases.status_code == 200, cases.text
            assert items.status_code == 200, items.text
            assert reports.status_code == 200, reports.text
            assert cases.json()["total"] == 0
            assert items.json()["total"] == 0
            assert reports.json()["total"] == 0

    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Case)) == 2
        assert await session.scalar(select(func.count()).select_from(FoundItem)) == 1
        assert await session.scalar(select(func.count()).select_from(FoundReport)) == 1
