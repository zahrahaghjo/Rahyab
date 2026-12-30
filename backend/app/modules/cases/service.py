from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions import AppException
from app.models.case import Case, generate_tracking_code
from app.models.case_history import CaseHistory
from app.models.message import Message
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.cases.schemas import (
    CaseCreateRequest,
    CaseDetailResponse,
    CaseQueue,
    CaseListResponse,
    CaseSummary,
    PersonSummary,
    OperatorResponse,
    SupportCaseDetailResponse,
    SupportCaseListResponse,
    SupportCaseSummary,
)
from app.modules.events.service import record_event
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
            passenger = await session.get(User, passenger_id)
            created_payload = _case_summary(case, None).model_dump(mode="json")
            if passenger is not None:
                created_payload["passenger"] = {
                    "id": str(passenger.id),
                    "username": passenger.username,
                }
            record_event(
                session,
                case_id=case.id,
                event_type="case.created",
                payload={"case": created_payload},
            )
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


def _support_case_summary(
    case: Case, passenger: User, agent: User | None
) -> SupportCaseSummary:
    return SupportCaseSummary(
        **_case_summary(case, agent).model_dump(),
        passenger=PersonSummary(id=passenger.id, username=passenger.username),
    )


def _support_case_detail(
    case: Case,
    passenger: User,
    agent: User | None,
    trip: Trip,
    vehicle: Vehicle,
) -> SupportCaseDetailResponse:
    return SupportCaseDetailResponse(
        **_support_case_summary(case, passenger, agent).model_dump(),
        trip=_trip_response(trip, vehicle),
    )


async def list_support_cases(
    session: AsyncSession,
    *,
    actor: User,
    queue: CaseQueue | None,
    tracking_code: str | None,
    item_type: str | None,
    page: int,
    page_size: int,
) -> SupportCaseListResponse:
    conditions = []
    if queue == "waiting":
        conditions.extend(
            [
                Case.status.in_(("ai_handling", "waiting_agent")),
                Case.assigned_agent_id.is_(None),
            ]
        )
    elif queue == "assigned":
        conditions.append(Case.status == "in_progress")
        if actor.role == "agent":
            conditions.append(Case.assigned_agent_id == actor.id)
        else:
            conditions.append(Case.assigned_agent_id.is_not(None))
    elif queue == "closed":
        conditions.append(Case.status == "closed")

    if tracking_code and tracking_code.strip():
        conditions.append(Case.tracking_code.ilike(f"%{tracking_code.strip()}%"))
    if item_type and item_type.strip():
        conditions.append(func.lower(Case.item_type) == item_type.strip().lower())

    total = await session.scalar(
        select(func.count()).select_from(Case).where(*conditions)
    )
    passenger = aliased(User)
    agent = aliased(User)
    rows = await session.execute(
        select(Case, passenger, agent)
        .join(passenger, Case.passenger_id == passenger.id)
        .outerjoin(agent, Case.assigned_agent_id == agent.id)
        .where(*conditions)
        .order_by(Case.updated_at.desc(), Case.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return SupportCaseListResponse(
        items=[
            _support_case_summary(case, passenger_user, assigned_agent)
            for case, passenger_user, assigned_agent in rows.all()
        ],
        total=total or 0,
        page=page,
        page_size=page_size,
    )


async def get_support_case(
    session: AsyncSession, case_id: UUID
) -> SupportCaseDetailResponse:
    passenger = aliased(User)
    agent = aliased(User)
    row = (
        await session.execute(
            select(Case, passenger, agent, Trip, Vehicle)
            .join(passenger, Case.passenger_id == passenger.id)
            .outerjoin(agent, Case.assigned_agent_id == agent.id)
            .join(Trip, Case.trip_id == Trip.id)
            .join(Vehicle, Trip.vehicle_id == Vehicle.id)
            .where(Case.id == case_id, Trip.passenger_id == Case.passenger_id)
        )
    ).one_or_none()
    if row is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    case, passenger_user, assigned_agent, trip, vehicle = row
    return _support_case_detail(
        case, passenger_user, assigned_agent, trip, vehicle
    )


def _operation_key(operation: str, key: UUID) -> str:
    return f"{operation}:{key}"


async def _locked_case(session: AsyncSession, case_id: UUID) -> Case:
    case = await session.scalar(
        select(Case).where(Case.id == case_id).with_for_update()
    )
    if case is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    return case


async def _case_operation_replay(
    session: AsyncSession,
    *,
    case: Case,
    key: str,
    event_type: str | tuple[str, ...],
    actor_id: UUID,
    to_agent_id: UUID,
    reason: str | None,
) -> CaseSummary | None:
    previous = await session.scalar(
        select(CaseHistory).where(
            CaseHistory.case_id == case.id,
            CaseHistory.idempotency_key == key,
        )
    )
    if previous is None:
        return None
    if (
        previous.event_type not in (event_type if isinstance(event_type, tuple) else (event_type,))
        or previous.actor_id != actor_id
        or previous.to_agent_id != to_agent_id
        or previous.reason != reason
    ):
        raise AppException(
            409,
            "IDEMPOTENCY_KEY_CONFLICT",
            "Idempotency key was already used with different request data.",
        )
    assigned_agent = await _assigned_agent(session, case)
    return _case_summary(case, assigned_agent)


async def claim_case(
    session: AsyncSession,
    *,
    case_id: UUID,
    agent: User,
    idempotency_key: UUID,
) -> CaseSummary:
    agent_id = agent.id
    await session.rollback()
    try:
        case = await _locked_case(session, case_id)
        key = _operation_key("claim", idempotency_key)
        replay = await _case_operation_replay(
            session,
            case=case,
            key=key,
            event_type="case_claimed",
            actor_id=agent_id,
            to_agent_id=agent_id,
            reason=None,
        )
        if replay is not None:
            await session.rollback()
            return replay
        if case.assigned_agent_id is not None:
            raise AppException(409, "CASE_ALREADY_ASSIGNED", "Case is already assigned")
        if case.status not in ("ai_handling", "waiting_agent"):
            raise AppException(409, "CASE_NOT_CLAIMABLE", "Case is not waiting for an agent")

        previous_agent_id = case.assigned_agent_id
        previous_status = case.status
        case.assigned_agent_id = agent_id
        case.status = "in_progress"
        case.assignment_version += 1
        case.revision += 1
        session.add(
            CaseHistory(
                case_id=case.id,
                actor_id=agent_id,
                to_agent_id=agent_id,
                event_type="case_claimed",
                idempotency_key=key,
            )
        )
        await session.flush()
        await session.refresh(case)
        assigned_agent = await session.get(User, agent_id)
        record_event(
            session,
            case_id=case.id,
            event_type="case.assignment_changed",
            payload={
                "assigned_agent": {
                    "id": str(agent_id),
                    "username": assigned_agent.username,
                },
                "previous_assigned_agent_id": (
                    str(previous_agent_id) if previous_agent_id else None
                ),
                "revision": case.revision,
            },
        )
        if case.status != previous_status:
            record_event(
                session,
                case_id=case.id,
                event_type="case.status_changed",
                payload={"status": case.status, "revision": case.revision},
            )
        response = _case_summary(case, assigned_agent)
        await session.commit()
        return response
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "CASE_ALREADY_ASSIGNED", "Case assignment changed") from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def assign_case(
    session: AsyncSession,
    *,
    case_id: UUID,
    target_agent_id: UUID,
    actor: User,
    idempotency_key: UUID,
    reason: str | None,
) -> CaseSummary:
    actor_id = actor.id
    await session.rollback()
    try:
        case = await _locked_case(session, case_id)
        target_agent = await session.get(User, target_agent_id)
        if target_agent is None or target_agent.role != "agent":
            raise AppException(404, "AGENT_NOT_FOUND", "Agent not found")

        key = _operation_key("assign", idempotency_key)
        replay = await _case_operation_replay(
            session,
            case=case,
            key=key,
            event_type=("case_assigned", "case_reassigned"),
            actor_id=actor_id,
            to_agent_id=target_agent.id,
            reason=reason,
        )
        if replay is not None:
            await session.rollback()
            return replay
        if case.status == "closed":
            raise AppException(409, "CASE_NOT_ASSIGNABLE", "Closed cases cannot be assigned")
        if case.assigned_agent_id == target_agent.id:
            raise AppException(409, "CASE_ALREADY_ASSIGNED", "Case is already assigned to this agent")
        if case.assigned_agent_id is not None and reason is None:
            raise AppException(422, "REASSIGNMENT_REASON_REQUIRED", "A reason is required when reassigning a case")

        previous_agent_id = case.assigned_agent_id
        previous_status = case.status
        case.assigned_agent_id = target_agent.id
        case.status = "in_progress"
        case.assignment_version += 1
        case.revision += 1
        session.add(
            CaseHistory(
                case_id=case.id,
                actor_id=actor_id,
                from_agent_id=previous_agent_id,
                to_agent_id=target_agent.id,
                event_type="case_reassigned" if previous_agent_id else "case_assigned",
                idempotency_key=key,
                reason=reason,
            )
        )
        await session.flush()
        await session.refresh(case)
        record_event(
            session,
            case_id=case.id,
            event_type="case.assignment_changed",
            payload={
                "assigned_agent": {
                    "id": str(target_agent.id),
                    "username": target_agent.username,
                },
                "previous_assigned_agent_id": (
                    str(previous_agent_id) if previous_agent_id else None
                ),
                "revision": case.revision,
            },
        )
        if case.status != previous_status:
            record_event(
                session,
                case_id=case.id,
                event_type="case.status_changed",
                payload={"status": case.status, "revision": case.revision},
            )
        response = _case_summary(case, target_agent)
        await session.commit()
        return response
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "CASE_ASSIGNMENT_CONFLICT", "Case assignment changed") from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise
