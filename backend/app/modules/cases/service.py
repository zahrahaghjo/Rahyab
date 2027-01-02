from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions import AppException
from app.models.case import Case, generate_tracking_code
from app.models.case_history import CaseHistory
from app.models.message import Message
from app.models.reservation import Reservation
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.cases.schemas import (
    AgentCaseDetail,
    AgentCaseListResponse,
    AgentCaseSummary,
    AssignRequest,
    CaseCreateRequest,
    CaseDetailResponse,
    CaseListResponse,
    CaseSummary,
    OperatorResponse,
)
from app.modules.events.service import record_event
from app.modules.reservations.schemas import ReservationResponse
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


def _reservation_response(
    reservation: Reservation, case_revision: int
) -> ReservationResponse:
    return ReservationResponse(
        id=reservation.id,
        found_item_id=reservation.found_item_id,
        found_report_id=reservation.found_report_id,
        case_id=reservation.case_id,
        case_revision=case_revision,
        agent_id=reservation.agent_id,
        status=reservation.status,
        reason=reservation.reason,
        cancelled_reason=reservation.cancelled_reason,
        reserved_at=reservation.reserved_at,
        cancelled_at=reservation.cancelled_at,
        delivered_at=reservation.delivered_at,
    )


def _agent_case_summary(
    case: Case,
    agent: User | None,
    passenger: User,
    latest_public_message: str | None,
) -> AgentCaseSummary:
    return AgentCaseSummary(
        **_case_summary(case, agent).model_dump(),
        passenger=OperatorResponse.model_validate(passenger),
        latest_public_message=latest_public_message,
    )


def _latest_public_message_expression():
    return (
        select(Message.content)
        .where(Message.case_id == Case.id, Message.visibility == "public")
        .order_by(Message.created_at.desc(), Message.id.desc())
        .limit(1)
        .correlate(Case)
        .scalar_subquery()
    )


async def list_agent_cases(
    session: AsyncSession,
    agent_id: UUID,
    page: int,
    page_size: int,
    queue: str | None,
    tracking_code: str | None,
    item_type: str | None,
    actor_role: str = "agent",
) -> AgentCaseListResponse:
    filters = []
    if queue == "waiting":
        filters.extend(
            [
                Case.assigned_agent_id.is_(None),
                Case.status.in_(("ai_handling", "waiting_agent")),
            ]
        )
    elif queue in ("mine", "assigned"):
        filters.append(Case.assigned_agent_id.is_not(None))
        filters.append(Case.status != "closed")
        if actor_role == "agent":
            filters.append(Case.assigned_agent_id == agent_id)
    elif queue == "closed":
        filters.append(Case.status == "closed")
    elif queue is not None:
        raise AppException(422, "VALIDATION_ERROR", "Invalid queue filter")

    if tracking_code and tracking_code.strip():
        pattern = f"%{tracking_code.strip()}%"
        filters.append(
            or_(
                Case.tracking_code.ilike(pattern),
                User.username.ilike(pattern),
            )
        )
    if item_type and item_type.strip():
        filters.append(Case.item_type.ilike(item_type.strip()))

    assigned_agent = aliased(User)
    base = (
        select(Case, assigned_agent, User, _latest_public_message_expression())
        .join(User, Case.passenger_id == User.id)
        .outerjoin(assigned_agent, Case.assigned_agent_id == assigned_agent.id)
        .where(*filters)
    )
    total = (
        await session.scalar(
            select(func.count())
            .select_from(Case)
            .join(User, Case.passenger_id == User.id)
            .where(*filters)
        )
        or 0
    )
    rows = (
        await session.execute(
            base.order_by(Case.updated_at.desc(), Case.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    return AgentCaseListResponse(
        items=[
            _agent_case_summary(case, agent, passenger, latest)
            for case, agent, passenger, latest in rows
        ],
        total=total,
        page=page,
        page_size=page_size,
    )


async def get_agent_case(
    session: AsyncSession,
    case_id: UUID,
) -> AgentCaseDetail:
    assigned_agent = aliased(User)
    latest = _latest_public_message_expression()
    row = (
        await session.execute(
            select(Case, assigned_agent, User, Trip, Vehicle, latest)
            .join(User, Case.passenger_id == User.id)
            .outerjoin(assigned_agent, Case.assigned_agent_id == assigned_agent.id)
            .join(Trip, Case.trip_id == Trip.id)
            .join(Vehicle, Trip.vehicle_id == Vehicle.id)
            .where(Case.id == case_id)
        )
    ).one_or_none()
    if row is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    case, agent, passenger, trip, vehicle, latest_message = row
    reservation = await session.scalar(
        select(Reservation)
        .where(Reservation.case_id == case.id)
        .order_by((Reservation.status == "active").desc(), Reservation.reserved_at.desc())
        .limit(1)
    )
    summary = _agent_case_summary(case, agent, passenger, latest_message)
    return AgentCaseDetail(
        **summary.model_dump(),
        trip=_trip_response(trip, vehicle),
        assignment_version=case.assignment_version,
        reservation=(
            _reservation_response(reservation, case.revision)
            if reservation is not None
            else None
        ),
    )


async def _history_by_key(
    session: AsyncSession, case_id: UUID, key: str
) -> CaseHistory | None:
    return await session.scalar(
        select(CaseHistory).where(
            CaseHistory.case_id == case_id, CaseHistory.idempotency_key == key
        )
    )


async def claim_case(
    session: AsyncSession,
    case_id: UUID,
    agent_id: UUID,
    reason: str | None = None,
    idempotency_key: UUID | None = None,
) -> AgentCaseDetail:
    await session.rollback()
    key = f"claim:{idempotency_key}" if idempotency_key else None
    try:
        case = await session.scalar(
            select(Case).where(Case.id == case_id).with_for_update()
        )
        if case is None:
            raise AppException(404, "CASE_NOT_FOUND", "Case not found")
        if key is not None:
            previous = await _history_by_key(session, case_id, key)
            if previous is not None:
                if (
                    previous.event_type != "case_claimed"
                    or previous.actor_id != agent_id
                    or previous.to_agent_id != agent_id
                    or previous.reason != reason
                ):
                    raise AppException(
                        409,
                        "IDEMPOTENCY_KEY_CONFLICT",
                        "Idempotency key was already used for a different request.",
                    )
                await session.rollback()
                return await get_agent_case(session, case_id)
        if case.assigned_agent_id == agent_id:
            await session.rollback()
            return await get_agent_case(session, case_id)
        if case.assigned_agent_id is not None:
            raise AppException(
                409, "CASE_ALREADY_ASSIGNED", "Case is already assigned to another agent"
            )
        if case.status not in ("ai_handling", "waiting_agent"):
            raise AppException(409, "CASE_NOT_CLAIMABLE", "Case cannot be claimed")

        previous_agent_id = case.assigned_agent_id
        previous_status = case.status
        case.assigned_agent_id = agent_id
        case.status = "in_progress"
        case.assignment_version += 1
        case.revision += 1
        case.updated_at = datetime.now(timezone.utc)
        session.add(
            CaseHistory(
                case_id=case.id,
                actor_id=agent_id,
                from_agent_id=None,
                to_agent_id=agent_id,
                event_type="case_claimed",
                idempotency_key=key,
                reason=reason,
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
        await session.commit()
        return await get_agent_case(session, case_id)
    except IntegrityError:
        await session.rollback()
        raise AppException(
            409, "CASE_ALREADY_ASSIGNED", "Case assignment changed"
        ) from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def assign_case(
    session: AsyncSession,
    case_id: UUID,
    actor: User,
    payload: AssignRequest,
) -> AgentCaseDetail:
    actor_id = actor.id
    actor_role = actor.role
    await session.rollback()
    key = f"assign:{payload.idempotency_key}" if payload.idempotency_key else None
    try:
        case = await session.scalar(
            select(Case).where(Case.id == case_id).with_for_update()
        )
        if case is None:
            raise AppException(404, "CASE_NOT_FOUND", "Case not found")
        if key is not None:
            previous = await _history_by_key(session, case_id, key)
            if previous is not None:
                if (
                    previous.event_type not in ("case_assigned", "case_reassigned")
                    or previous.actor_id != actor_id
                    or previous.to_agent_id != payload.agent_id
                    or previous.reason != payload.reason
                ):
                    raise AppException(
                        409,
                        "IDEMPOTENCY_KEY_CONFLICT",
                        "Idempotency key was already used for a different request.",
                    )
                await session.rollback()
                return await get_agent_case(session, case_id)
        if actor_role == "agent":
            if case.assigned_agent_id is None:
                raise AppException(
                    403,
                    "FORBIDDEN",
                    "You do not have permission to access this resource",
                )
            if case.assigned_agent_id != actor_id:
                raise AppException(404, "CASE_NOT_FOUND", "Case not found")
        if case.status == "closed":
            raise AppException(409, "CASE_NOT_ASSIGNABLE", "Case is closed")
        if case.assigned_agent_id == payload.agent_id:
            raise AppException(
                409,
                "CASE_ALREADY_ASSIGNED",
                "Case is already assigned to this agent",
            )
        target = await session.get(User, payload.agent_id)
        if target is None or target.role != "agent":
            raise AppException(404, "AGENT_NOT_FOUND", "Support agent not found")
        if case.assigned_agent_id is not None and not payload.reason:
            raise AppException(
                422,
                "REASSIGNMENT_REASON_REQUIRED",
                "A reason is required when reassigning a case",
            )

        previous_agent_id = case.assigned_agent_id
        previous_status = case.status
        case.assigned_agent_id = target.id
        case.status = "in_progress"
        case.assignment_version += 1
        case.revision += 1
        case.updated_at = datetime.now(timezone.utc)
        session.add(
            CaseHistory(
                case_id=case.id,
                actor_id=actor_id,
                from_agent_id=previous_agent_id,
                to_agent_id=target.id,
                event_type="case_reassigned" if previous_agent_id else "case_assigned",
                idempotency_key=key,
                reason=payload.reason,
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
                    "id": str(target.id),
                    "username": target.username,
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
        await session.commit()
        return await get_agent_case(session, case_id)
    except IntegrityError:
        await session.rollback()
        raise AppException(
            409, "CASE_ASSIGNMENT_CONFLICT", "Case assignment changed"
        ) from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def escalate_case(
    session: AsyncSession,
    case_id: UUID,
    passenger_id: UUID,
    reason: str | None = None,
    idempotency_key: UUID | None = None,
) -> CaseSummary:
    await session.rollback()
    key = f"escalate:{idempotency_key}" if idempotency_key else None
    try:
        case = await session.scalar(
            select(Case)
            .where(Case.id == case_id, Case.passenger_id == passenger_id)
            .with_for_update()
        )
        if case is None:
            raise AppException(404, "CASE_NOT_FOUND", "Case not found")
        if key is not None:
            previous = await _history_by_key(session, case_id, key)
            if previous is not None:
                if (
                    previous.event_type != "case_escalated"
                    or previous.actor_id != passenger_id
                    or previous.reason != reason
                ):
                    raise AppException(
                        409,
                        "IDEMPOTENCY_KEY_CONFLICT",
                        "Idempotency key was already used for a different request.",
                    )
                case_id_value = case.id
                await session.rollback()
                return await _passenger_case_summary(
                    session, passenger_id, case_id_value
                )
        if case.status == "waiting_agent":
            case_id_value = case.id
            await session.rollback()
            return await _passenger_case_summary(session, passenger_id, case_id_value)
        if case.status != "ai_handling" or case.assigned_agent_id is not None:
            raise AppException(409, "CASE_NOT_ACTIVE", "Case cannot be escalated")

        case.status = "waiting_agent"
        case.assignment_version += 1
        case.revision += 1
        case.updated_at = datetime.now(timezone.utc)
        session.add(
            CaseHistory(
                case_id=case.id,
                actor_id=passenger_id,
                event_type="case_escalated",
                idempotency_key=key,
                reason=reason,
            )
        )
        await session.flush()
        await session.refresh(case)
        record_event(
            session,
            case_id=case.id,
            event_type="case.status_changed",
            payload={"status": case.status, "revision": case.revision},
        )
        await session.commit()
        return _case_summary(case, None)
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def list_agents(session: AsyncSession) -> list[OperatorResponse]:
    rows = await session.scalars(
        select(User).where(User.role == "agent").order_by(User.username, User.id)
    )
    return [OperatorResponse.model_validate(row) for row in rows]


async def _passenger_case_summary(
    session: AsyncSession, passenger_id: UUID, case_id: UUID
) -> CaseSummary:
    row = (
        await session.execute(
            select(Case, User)
            .outerjoin(User, Case.assigned_agent_id == User.id)
            .where(Case.id == case_id, Case.passenger_id == passenger_id)
        )
    ).one_or_none()
    if row is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    case, agent = row
    return _case_summary(case, agent)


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
