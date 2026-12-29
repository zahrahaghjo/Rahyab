from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.models.case import Case, generate_tracking_code
from app.models.message import Message
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.cases.schemas import (
    CaseCreateRequest,
    CaseDetailResponse,
    CaseListResponse,
    CaseSummary,
    OperatorResponse,
)
from app.modules.trips.schemas import TripResponse, VehicleResponse

ITEM_TYPE_TITLES = {
    "bag": "کوله پشتی و کیف",
    "documents": "مدارک",
    "electronics": "لوازم الکترونیکی",
    "clothing": "پوشاک",
    "other": "سایر",
}


def case_title(item_type: str) -> str:
    return ITEM_TYPE_TITLES.get(item_type, item_type)


def _trip_response(trip: Trip, vehicle: Vehicle) -> TripResponse:
    return TripResponse(
        id=trip.id,
        vehicle=VehicleResponse.model_validate(vehicle),
        driver_name=trip.driver_name,
        started_at=trip.started_at,
        ended_at=trip.ended_at,
    )


def _case_summary(case: Case, agent: User | None) -> CaseSummary:
    return CaseSummary(
        id=case.id,
        tracking_code=case.tracking_code,
        trip_id=case.trip_id,
        title=case_title(case.item_type),
        item_type=case.item_type,
        description=case.description,
        status=case.status,
        assigned_operator=OperatorResponse.model_validate(agent) if agent else None,
        revision=case.revision,
        created_at=case.created_at,
        updated_at=case.updated_at,
    )


def _case_detail(
    case: Case,
    agent: User | None,
    trip: Trip,
    vehicle: Vehicle,
) -> CaseDetailResponse:
    summary = _case_summary(case, agent)
    return CaseDetailResponse(
        **summary.model_dump(),
        trip=_trip_response(trip, vehicle),
    )


def _build_initial_message(
    case_id: UUID,
    passenger_id: UUID,
    payload: CaseCreateRequest,
) -> Message:
    return Message(
        case_id=case_id,
        sender_id=passenger_id,
        role="passenger",
        visibility="public",
        content=payload.description,
        client_message_id=str(payload.client_message_id),
        stream_status="completed",
    )


async def _find_case_by_idempotency_key(
    session: AsyncSession,
    passenger_id: UUID,
    client_message_id: str,
) -> Case | None:
    return await session.scalar(
        select(Case).where(
            Case.passenger_id == passenger_id,
            Case.client_message_id == client_message_id,
        )
    )


def _ensure_matching_payload(case: Case, payload: CaseCreateRequest) -> None:
    if (
        case.trip_id != payload.trip_id
        or case.item_type != payload.item_type
        or case.description != payload.description
    ):
        raise AppException(
            409,
            "CLIENT_MESSAGE_ID_CONFLICT",
            "Client message ID is already in use with different case data.",
        )


async def _assigned_agent(session: AsyncSession, case: Case) -> User | None:
    if case.assigned_agent_id is None:
        return None
    return await session.get(User, case.assigned_agent_id)


async def _get_owned_trip(
    session: AsyncSession,
    passenger_id: UUID,
    trip_id: UUID,
) -> tuple[Trip, Vehicle]:
    result = await session.execute(
        select(Trip, Vehicle)
        .join(Vehicle, Trip.vehicle_id == Vehicle.id)
        .where(Trip.id == trip_id, Trip.passenger_id == passenger_id)
    )
    row = result.one_or_none()
    if row is None:
        raise AppException(404, "TRIP_NOT_FOUND", "Trip not found")
    return row[0], row[1]


async def create_case(
    session: AsyncSession,
    passenger_id: UUID,
    payload: CaseCreateRequest,
) -> CaseSummary:
    client_message_id = str(payload.client_message_id)
    existing = await _find_case_by_idempotency_key(
        session, passenger_id, client_message_id
    )
    if existing is not None:
        _ensure_matching_payload(existing, payload)
        return _case_summary(existing, await _assigned_agent(session, existing))

    await _get_owned_trip(session, passenger_id, payload.trip_id)

    for _ in range(5):
        case = Case(
            passenger_id=passenger_id,
            trip_id=payload.trip_id,
            item_type=payload.item_type,
            description=payload.description,
            tracking_code=generate_tracking_code(),
            client_message_id=client_message_id,
        )
        try:
            session.add(case)
            await session.flush()
            session.add(_build_initial_message(case.id, passenger_id, payload))
            await session.flush()
            await session.refresh(case)
            await session.commit()
            return _case_summary(case, None)
        except IntegrityError:
            await session.rollback()
            existing = await _find_case_by_idempotency_key(
                session, passenger_id, client_message_id
            )
            if existing is not None:
                _ensure_matching_payload(existing, payload)
                return _case_summary(
                    existing, await _assigned_agent(session, existing)
                )
        except Exception:
            await session.rollback()
            raise

    raise AppException(
        409,
        "TRACKING_CODE_CONFLICT",
        "Could not generate a unique tracking code.",
    )


async def list_passenger_cases(
    session: AsyncSession,
    passenger_id: UUID,
    page: int,
    page_size: int,
) -> CaseListResponse:
    total = await session.scalar(
        select(func.count()).select_from(Case).where(Case.passenger_id == passenger_id)
    )
    result = await session.execute(
        select(Case, User)
        .outerjoin(User, Case.assigned_agent_id == User.id)
        .where(Case.passenger_id == passenger_id)
        .order_by(Case.created_at.desc(), Case.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return CaseListResponse(
        items=[_case_summary(case, agent) for case, agent in result.all()],
        total=total,
        page=page,
        page_size=page_size,
    )


async def get_passenger_case(
    session: AsyncSession,
    passenger_id: UUID,
    case_id: UUID,
) -> CaseDetailResponse:
    result = await session.execute(
        select(Case, User, Trip, Vehicle)
        .outerjoin(User, Case.assigned_agent_id == User.id)
        .join(Trip, Case.trip_id == Trip.id)
        .join(Vehicle, Trip.vehicle_id == Vehicle.id)
        .where(
            Case.id == case_id,
            Case.passenger_id == passenger_id,
            Trip.passenger_id == passenger_id,
        )
    )
    row = result.one_or_none()
    if row is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    case, agent, trip, vehicle = row
    return _case_detail(case, agent, trip, vehicle)
