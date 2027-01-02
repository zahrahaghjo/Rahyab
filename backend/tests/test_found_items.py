from datetime import datetime, timezone
from uuid import UUID

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select

from app.models import Case, FoundItem, FoundReport, Reservation

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture(autouse=True)
async def found_item_tables(session_factory) -> None:
    async with session_factory() as session:
        connection = await session.connection()
        for table in (Case.__table__, FoundItem.__table__, FoundReport.__table__, Reservation.__table__):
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


async def test_vehicle_is_required_for_found_item_create_and_list_is_support_only(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await _login(client, "agent-a", "agent-a-password")
    vehicles = await client.get("/api/v1/vehicles")
    assert vehicles.status_code == 200, vehicles.text
    assert any(
        vehicle["id"] == str(accounts_and_trips["shared_vehicle_id"])
        and vehicle["model"]
        and vehicle["plate_number"]
        for vehicle in vehicles.json()
    )

    missing_vehicle = await client.post(
        "/api/v1/found-items",
        json={
            "item_type": "bag",
            "description": "Black travel bag",
            "location": "Rear seat",
            "private_marker": "Small red ribbon inside",
            "found_at": "2026-12-29T10:00:00Z",
        },
    )
    assert missing_vehicle.status_code == 422

    null_vehicle = await client.post(
        "/api/v1/found-items",
        json={
            "vehicle_id": None,
            "item_type": "bag",
            "description": "Black travel bag",
            "location": "Rear seat",
            "private_marker": "Small red ribbon inside",
            "found_at": "2026-12-29T10:00:00Z",
        },
    )
    assert null_vehicle.status_code == 422

    await _login(client, "passenger-a", "passenger-a-password")
    forbidden = await client.get("/api/v1/vehicles")
    assert forbidden.status_code == 403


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


async def test_editing_active_report_updates_item_and_match_results(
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
            description="Blue canvas backpack",
        )
        session.add(case)
        await session.flush()
        item = FoundItem(
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="bag",
            description="Black leather purse",
            location="Rear seat",
            private_marker="Red ribbon",
            status="free",
            found_at=datetime.now(timezone.utc),
        )
        session.add(item)
        await session.flush()
        report = FoundReport(
            tracking_code="F-912346",
            found_item_id=item.id,
            vehicle_id=item.vehicle_id,
            item_type=item.item_type,
            description=item.description,
            location=item.location,
            found_at=item.found_at,
            status="active",
        )
        session.add(report)
        await session.flush()
        case_id, item_id, report_id = case.id, item.id, report.id

    await _login(client, "agent-a", "agent-a-password")
    before = await client.get(f"/api/v1/found-reports/{report_id}/matches")
    assert before.status_code == 200
    before_row = next(
        row for row in before.json()["items"] if row["case_id"] == str(case_id)
    )

    updated = await client.patch(
        f"/api/v1/found-reports/{report_id}",
        json={"description": "Blue canvas backpack"},
    )
    assert updated.status_code == 200
    assert updated.json()["description"] == "Blue canvas backpack"

    item_response = await client.get(f"/api/v1/found-items/{item_id}")
    assert item_response.status_code == 200
    assert item_response.json()["description"] == "Blue canvas backpack"

    after = await client.get(f"/api/v1/found-reports/{report_id}/matches")
    assert after.status_code == 200
    after_row = next(
        row for row in after.json()["items"] if row["case_id"] == str(case_id)
    )
    assert after_row["score"] > before_row["score"]
    assert any(
        reason["field"] == "description" and "blue" in reason["message"]
        for reason in after_row["reasons"]
    )


async def test_editing_canonical_item_preserves_merged_report_history(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory.begin() as session:
        items = [
            FoundItem(
                vehicle_id=accounts_and_trips["shared_vehicle_id"],
                item_type="bag",
                description=f"Original report {index}",
                location="Rear seat",
                private_marker="Blue triangle",
                status="free",
                found_at=datetime.now(timezone.utc),
            )
            for index in range(2)
        ]
        session.add_all(items)
        await session.flush()
        reports = [
            FoundReport(
                tracking_code=f"F-92000{index}",
                found_item_id=items[index].id,
                vehicle_id=items[index].vehicle_id,
                item_type=items[index].item_type,
                description=items[index].description,
                location=items[index].location,
                found_at=items[index].found_at,
                status="active",
            )
            for index in range(2)
        ]
        session.add_all(reports)
        await session.flush()
        canonical_id = items[1].id

    await _login(client, "agent-a", "agent-a-password")
    merged = await client.post(
        "/api/v1/found-reports/merge",
        json={
            "source_tracking_code": "F-920000",
            "target_tracking_code": "F-920001",
            "reason": "Confirmed same item",
        },
    )
    assert merged.status_code == 200, merged.text
    updated = await client.patch(
        f"/api/v1/found-items/{canonical_id}",
        json={"description": "Updated canonical description"},
    )
    assert updated.status_code == 200
    reports = {report["tracking_code"]: report for report in updated.json()["reports"]}
    assert reports["F-920001"]["description"] == "Updated canonical description"
    assert reports["F-920000"]["description"] == "Original report 0"


async def test_passenger_cannot_read_support_found_items(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory.begin() as session:
        item = FoundItem(
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="bag",
            description="Private clue item",
            location="rear",
            private_marker="Secret driver clue",
            status="free",
            found_at=datetime.now(timezone.utc),
        )
        session.add(item)
        await session.flush()
        item_id = item.id
    await _login(client, "passenger-a", "passenger-a-password")
    response = await client.get("/api/v1/found-items")
    assert response.status_code == 403
    detail = await client.get(f"/api/v1/found-items/{item_id}")
    assert detail.status_code == 403
    assert "Secret driver clue" not in detail.text


async def test_merge_preserves_codes_and_one_shared_reservation_state(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            assigned_agent_id=accounts_and_trips["agent_id"],
            item_type="electronics", description="Earbud case",
        )
        items = [
            FoundItem(vehicle_id=accounts_and_trips["shared_vehicle_id"], item_type="electronics", description="Earbud case", location="front", private_marker="blue mark", status="free", found_at=datetime.now(timezone.utc)),
            FoundItem(vehicle_id=accounts_and_trips["shared_vehicle_id"], item_type="electronics", description="Earbud case", location="rear", private_marker="blue mark", status="free", found_at=datetime.now(timezone.utc)),
        ]
        session.add_all([case, *items])
        await session.flush()
        reports = [
            FoundReport(tracking_code="F-710001", found_item_id=items[0].id, vehicle_id=items[0].vehicle_id, item_type="electronics", description="Earbud case", location="front", found_at=items[0].found_at, status="active"),
            FoundReport(tracking_code="F-820001", found_item_id=items[1].id, vehicle_id=items[1].vehicle_id, item_type="electronics", description="Earbud case", location="rear", found_at=items[1].found_at, status="active"),
        ]
        session.add_all(reports)
        await session.flush()
        reservation = Reservation(found_item_id=items[1].id, found_report_id=reports[1].id, agent_id=accounts_and_trips["agent_id"], case_id=case.id, status="active", reason="Match confirmed")
        session.add(reservation)

    await _login(client, "agent-a", "agent-a-password")
    response = await client.post(
        "/api/v1/found-reports/merge",
        json={"source_tracking_code": "F-710001", "target_tracking_code": "F-820001", "reason": "Private clue confirmed"},
    )
    assert response.status_code == 200, response.text
    assert set(response.json()["tracking_codes"]) == {"F-710001", "F-820001"}
    assert response.json()["item_status"] == "reserved"
    replay = await client.post(
        "/api/v1/found-reports/merge",
        json={"source_tracking_code": "F-710001", "target_tracking_code": "F-820001", "reason": "Private clue confirmed"},
    )
    assert replay.status_code == 200
    assert replay.json()["merged"] is False
    async with session_factory() as session:
        current_reservation = await session.get(Reservation, reservation.id)
        assert current_reservation.found_item_id == UUID(response.json()["canonical_found_item_id"])
        assert current_reservation.status == "active"
        source = await session.scalar(select(FoundReport).where(FoundReport.tracking_code == "F-710001"))
        assert source.status == "merged"
        assert source.merged_by_agent_id == accounts_and_trips["agent_id"]


async def test_merge_rejects_two_active_reservations_without_partial_changes(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory.begin() as session:
        cases = [
            Case(passenger_id=accounts_and_trips["passenger_a_id"], trip_id=accounts_and_trips["passenger_a_shared_trip_id"], assigned_agent_id=accounts_and_trips["agent_id"], item_type="bag", description="Black bag"),
            Case(passenger_id=accounts_and_trips["passenger_b_id"], trip_id=accounts_and_trips["passenger_b_shared_trip_id"], assigned_agent_id=accounts_and_trips["agent_id"], item_type="bag", description="Black bag"),
        ]
        items = [
            FoundItem(vehicle_id=accounts_and_trips["shared_vehicle_id"], item_type="bag", description="Black bag", location="front", private_marker="zipper mark", status="reserved", found_at=datetime.now(timezone.utc)),
            FoundItem(vehicle_id=accounts_and_trips["other_vehicle_id"], item_type="bag", description="Black bag", location="rear", private_marker="zipper mark", status="reserved", found_at=datetime.now(timezone.utc)),
        ]
        session.add_all([*cases, *items])
        await session.flush()
        reports = [
            FoundReport(tracking_code="F-710002", found_item_id=items[0].id, vehicle_id=items[0].vehicle_id, item_type="bag", description="Black bag", location="front", found_at=items[0].found_at, status="active"),
            FoundReport(tracking_code="F-820002", found_item_id=items[1].id, vehicle_id=items[1].vehicle_id, item_type="bag", description="Black bag", location="rear", found_at=items[1].found_at, status="active"),
        ]
        session.add_all(reports)
        await session.flush()
        reservations = [
            Reservation(found_item_id=items[0].id, found_report_id=reports[0].id, agent_id=accounts_and_trips["agent_id"], case_id=cases[0].id, status="active", reason="case A match"),
            Reservation(found_item_id=items[1].id, found_report_id=reports[1].id, agent_id=accounts_and_trips["agent_id"], case_id=cases[1].id, status="active", reason="case B match"),
        ]
        session.add_all(reservations)

    await _login(client, "agent-a", "agent-a-password")
    response = await client.post(
        "/api/v1/found-reports/merge",
        json={"source_tracking_code": "F-710002", "target_tracking_code": "F-820002", "reason": "Potential duplicate"},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "ACTIVE_RESERVATION_CONFLICT"
    async with session_factory() as session:
        source = await session.scalar(select(FoundReport).where(FoundReport.tracking_code == "F-710002"))
        target = await session.scalar(select(FoundReport).where(FoundReport.tracking_code == "F-820002"))
        assert source.status == target.status == "active"
        assert source.found_item_id != target.found_item_id
