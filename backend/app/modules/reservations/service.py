from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions import AppException
from app.models import Case, CaseHistory, FoundItem, FoundReport, Message, Reservation, User
from app.modules.chat.schemas import PublicMessage
from app.modules.events.service import record_event
from app.modules.reservations.schemas import (
    CaseHistoryItem,
    CaseHistoryResponse,
    CloseCaseResponse,
    HandoverResponse,
    ReservationResponse,
)


def _response(reservation: Reservation, case_revision: int) -> ReservationResponse:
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


def _key(operation: str, key: UUID) -> str:
    return f"{operation}:{key}"


async def _locked_case(session: AsyncSession, case_id: UUID, agent_id: UUID) -> Case:
    case = await session.scalar(
        select(Case).where(Case.id == case_id).with_for_update()
    )
    if case is None or case.assigned_agent_id != agent_id:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    return case


async def _locked_canonical_item(
    session: AsyncSession, requested_item_id: UUID
) -> FoundItem:
    """Resolve a possibly stale item ID and lock its alias chain consistently."""
    requested = await session.get(FoundItem, requested_item_id)
    if requested is None:
        raise AppException(404, "FOUND_ITEM_NOT_FOUND", "Found item not found")

    # Resolve first, then lock every known row in stable order, matching merge's
    # lock order. Revalidate under lock so a concurrent merge cannot leave us
    # reserving the old alias.
    item_ids = {requested_item_id}
    current = requested
    while current.merged_into_item_id is not None:
        next_id = current.merged_into_item_id
        if next_id in item_ids:
            raise AppException(409, "ITEM_MERGE_CYCLE", "Invalid canonical item chain")
        item_ids.add(next_id)
        current = await session.get(FoundItem, next_id)
        if current is None:
            raise AppException(409, "CANONICAL_ITEM_MISSING", "Canonical item is unavailable")

    locked_items = list(
        await session.scalars(
            select(FoundItem)
            .where(FoundItem.id.in_(item_ids))
            .order_by(FoundItem.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    locked_by_id = {item.id: item for item in locked_items}
    if len(locked_by_id) != len(item_ids):
        raise AppException(409, "CANONICAL_ITEM_MISSING", "Canonical item is unavailable")

    current = locked_by_id[requested_item_id]
    seen: set[UUID] = set()
    while current.merged_into_item_id is not None:
        if current.id in seen:
            raise AppException(409, "ITEM_MERGE_CYCLE", "Invalid canonical item chain")
        seen.add(current.id)
        next_id = current.merged_into_item_id
        next_item = locked_by_id.get(next_id)
        if next_item is None:
            # The chain changed while locks were being acquired. Refuse this
            # stale request; a retry will resolve against the committed merge.
            raise AppException(
                409,
                "ITEM_MERGED_DURING_RESERVATION",
                "Item identity changed; retry with the current item",
            )
        current = next_item
    return current


def _ensure_active_case(case: Case) -> None:
    if case.status != "in_progress":
        raise AppException(409, "CASE_NOT_ACTIVE", "Case is not open for agent actions")


async def _history_by_key(
    session: AsyncSession, case_id: UUID, key: str
) -> CaseHistory | None:
    return await session.scalar(
        select(CaseHistory).where(
            CaseHistory.case_id == case_id,
            CaseHistory.idempotency_key == key,
        )
    )


def _check_replay(
    history: CaseHistory,
    *,
    event_type: str,
    agent_id: UUID,
    reason: str | None = None,
    reservation_id: UUID | None = None,
    check_reservation_id: bool = False,
) -> None:
    if (
        history.event_type != event_type
        or history.actor_id != agent_id
        or history.reason != reason
        or (check_reservation_id and history.reservation_id != reservation_id)
    ):
        raise AppException(
            409,
            "IDEMPOTENCY_KEY_CONFLICT",
            "Idempotency key was already used for a different request.",
        )


async def _commit(session: AsyncSession) -> None:
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "RESERVATION_CONFLICT", "Reservation state changed") from None


async def reserve(
    session: AsyncSession,
    agent_id: UUID,
    case_id: UUID,
    found_item_id: UUID,
    reason: str,
    idempotency_key: UUID,
) -> ReservationResponse:
    await session.rollback()
    try:
        case = await _locked_case(session, case_id, agent_id)
        item = await _locked_canonical_item(session, found_item_id)
        key = _key("reserve", idempotency_key)
        previous = await _history_by_key(session, case_id, key)
        if previous is not None:
            _check_replay(
                previous,
                event_type="reservation_created",
                agent_id=agent_id,
                reason=reason,
            )
            reservation = await session.get(Reservation, previous.reservation_id)
            if reservation is None or reservation.found_item_id != item.id:
                raise AppException(
                    409,
                    "IDEMPOTENCY_KEY_CONFLICT",
                    "Idempotency key was already used for another item.",
                )
            result = _response(reservation, case.revision)
            await session.rollback()
            return result

        _ensure_active_case(case)
        if item.status != "free":
            raise AppException(409, "ITEM_ALREADY_RESERVED", "Item is not available")

        active_case_reservation = await session.scalar(
            select(Reservation.id).where(
                Reservation.case_id == case_id,
                Reservation.status == "active",
            )
        )
        if active_case_reservation is not None:
            raise AppException(
                409,
                "CASE_ALREADY_RESERVED",
                "Case already has an active reservation",
            )

        report = await session.scalar(
            select(FoundReport)
            .where(
                FoundReport.found_item_id == item.id,
                FoundReport.status == "active",
            )
            .order_by(FoundReport.created_at.asc(), FoundReport.id.asc())
            .limit(1)
        )
        reservation = Reservation(
            found_item_id=item.id,
            found_report_id=report.id if report is not None else None,
            agent_id=agent_id,
            case_id=case_id,
            status="active",
            reason=reason,
        )
        item.status = "reserved"
        case.revision += 1
        session.add(reservation)
        await session.flush()
        session.add(
            CaseHistory(
                case_id=case_id,
                reservation_id=reservation.id,
                actor_id=agent_id,
                event_type="reservation_created",
                idempotency_key=key,
                reason=reason,
            )
        )
        await session.flush()
        record_event(
            session,
            case_id=case_id,
            event_type="case.status_changed",
            payload={"status": case.status, "revision": case.revision},
        )
        result = _response(reservation, case.revision)
        await _commit(session)
        return result
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "RESERVATION_CONFLICT", "Reservation state changed") from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def get_reservation(
    session: AsyncSession, reservation_id: UUID, agent_id: UUID
) -> ReservationResponse:
    row = await session.execute(
        select(Reservation, Case.revision)
        .join(Case, Reservation.case_id == Case.id)
        .where(Reservation.id == reservation_id, Case.assigned_agent_id == agent_id)
    )
    result_row = row.one_or_none()
    if result_row is None:
        raise AppException(404, "RESERVATION_NOT_FOUND", "Reservation not found")
    reservation, case_revision = result_row
    result = _response(reservation, case_revision)
    await session.rollback()
    return result


async def _locked_reservation(
    session: AsyncSession, reservation_id: UUID, case_id: UUID
) -> Reservation | None:
    # The pre-lock lookup may have cached an active reservation that another
    # transaction cancelled or moved while we waited for the case lock.
    return await session.scalar(
        select(Reservation)
        .where(Reservation.id == reservation_id, Reservation.case_id == case_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def cancel(
    session: AsyncSession,
    agent_id: UUID,
    reservation_id: UUID,
    reason: str,
    idempotency_key: UUID,
) -> ReservationResponse:
    await session.rollback()
    try:
        reservation = await session.scalar(
            select(Reservation).where(Reservation.id == reservation_id)
        )
        if reservation is None:
            raise AppException(404, "RESERVATION_NOT_FOUND", "Reservation not found")
        case = await _locked_case(session, reservation.case_id, agent_id)
        key = _key("cancel", idempotency_key)
        previous = await _history_by_key(session, case.id, key)
        if previous is not None:
            _check_replay(
                previous,
                event_type="reservation_cancelled",
                agent_id=agent_id,
                reason=reason,
                reservation_id=reservation_id,
                check_reservation_id=True,
            )
            await session.refresh(reservation)
            reservation_response = _response(reservation, case.revision)
            await session.rollback()
            return reservation_response

        _ensure_active_case(case)
        reservation = await _locked_reservation(session, reservation_id, case.id)
        if reservation is None:
            raise AppException(404, "RESERVATION_NOT_FOUND", "Reservation not found")
        if reservation.status != "active":
            raise AppException(409, "RESERVATION_NOT_ACTIVE", "Reservation is not active")
        item = await session.scalar(
            select(FoundItem).where(FoundItem.id == reservation.found_item_id).with_for_update()
        )
        if item is None or item.status != "reserved":
            raise AppException(409, "RESERVATION_STATE_CONFLICT", "Item reservation state is invalid")

        reservation.status = "cancelled"
        reservation.cancelled_reason = reason
        reservation.cancelled_at = datetime.now(timezone.utc)
        item.status = "free"
        case.revision += 1
        session.add(
            CaseHistory(
                case_id=case.id,
                reservation_id=reservation.id,
                actor_id=agent_id,
                event_type="reservation_cancelled",
                idempotency_key=key,
                reason=reason,
            )
        )
        await session.flush()
        record_event(
            session,
            case_id=case.id,
            event_type="case.status_changed",
            payload={"status": case.status, "revision": case.revision},
        )
        result = _response(reservation, case.revision)
        await _commit(session)
        return result
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "RESERVATION_CONFLICT", "Reservation state changed") from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def handover(
    session: AsyncSession,
    agent_id: UUID,
    reservation_id: UUID,
    idempotency_key: UUID,
) -> HandoverResponse:
    await session.rollback()
    try:
        reservation = await session.scalar(
            select(Reservation).where(Reservation.id == reservation_id)
        )
        if reservation is None:
            raise AppException(404, "RESERVATION_NOT_FOUND", "Reservation not found")
        case = await _locked_case(session, reservation.case_id, agent_id)
        key = _key("handover", idempotency_key)
        previous = await _history_by_key(session, case.id, key)
        if previous is not None:
            _check_replay(
                previous,
                event_type="reservation_delivered",
                agent_id=agent_id,
                reservation_id=reservation_id,
                check_reservation_id=True,
            )
            await session.refresh(reservation)
            response = HandoverResponse(
                reservation=_response(reservation, case.revision),
                case=CloseCaseResponse(
                    case_id=case.id,
                    status="closed",
                    revision=case.revision,
                ),
            )
            await session.rollback()
            return response

        _ensure_active_case(case)
        reservation = await _locked_reservation(session, reservation_id, case.id)
        if reservation is None or reservation.status != "active":
            raise AppException(409, "RESERVATION_NOT_ACTIVE", "Only an active reservation can be delivered")
        item = await session.scalar(
            select(FoundItem).where(FoundItem.id == reservation.found_item_id).with_for_update()
        )
        if item is None or item.status != "reserved":
            raise AppException(409, "RESERVATION_STATE_CONFLICT", "Item reservation state is invalid")

        reservation.status = "delivered"
        reservation.delivered_at = datetime.now(timezone.utc)
        item.status = "delivered"
        case.status = "closed"
        case.revision += 1
        confirmation = Message(
            case_id=case.id,
            sender_id=agent_id,
            role="agent",
            visibility="public",
            content="وسیلهٔ جامانده برای شما تحویل شد.",
            stream_status="completed",
            created_at=datetime.now(timezone.utc),
        )
        session.add(confirmation)
        session.add(
            CaseHistory(
                case_id=case.id,
                reservation_id=reservation.id,
                actor_id=agent_id,
                event_type="reservation_delivered",
                idempotency_key=key,
            )
        )
        await session.flush()
        await session.refresh(confirmation)
        record_event(
            session,
            case_id=case.id,
            event_type="case.status_changed",
            payload={"status": case.status, "revision": case.revision},
        )
        record_event(
            session,
            case_id=case.id,
            event_type="message.created",
            payload={
                "message": PublicMessage.model_validate(confirmation).model_dump(
                    mode="json"
                )
            },
        )
        response = HandoverResponse(
            reservation=_response(reservation, case.revision),
            case=CloseCaseResponse(case_id=case.id, status="closed", revision=case.revision),
        )
        await _commit(session)
        return response
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "RESERVATION_CONFLICT", "Reservation state changed") from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def history(
    session: AsyncSession,
    case_id: UUID,
    reader_id: UUID,
    page: int,
    page_size: int,
    *,
    is_admin: bool = False,
) -> CaseHistoryResponse:
    case_query = select(Case.id).where(Case.id == case_id)
    if not is_admin:
        case_query = case_query.where(Case.assigned_agent_id == reader_id)
    case = await session.scalar(case_query)
    if case is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    total = await session.scalar(
        select(func.count()).select_from(CaseHistory).where(CaseHistory.case_id == case_id)
    )
    previous_agent = aliased(User)
    next_agent = aliased(User)
    actor = aliased(User)
    rows = await session.execute(
        select(
            CaseHistory,
            actor.username,
            previous_agent.username,
            next_agent.username,
        )
        .outerjoin(actor, CaseHistory.actor_id == actor.id)
        .outerjoin(previous_agent, CaseHistory.from_agent_id == previous_agent.id)
        .outerjoin(next_agent, CaseHistory.to_agent_id == next_agent.id)
        .where(CaseHistory.case_id == case_id)
        .order_by(CaseHistory.created_at.desc(), CaseHistory.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    response = CaseHistoryResponse(
        items=[
            CaseHistoryItem(
                id=entry.id,
                reservation_id=entry.reservation_id,
                event_type=entry.event_type,
                actor_id=entry.actor_id,
                actor_username=username,
                from_agent_id=entry.from_agent_id,
                from_agent_username=previous_username,
                to_agent_id=entry.to_agent_id,
                to_agent_username=next_username,
                reason=entry.reason,
                created_at=entry.created_at,
            )
            for entry, username, previous_username, next_username in rows.all()
        ],
        total=total or 0,
        page=page,
        page_size=page_size,
    )
    await session.rollback()
    return response


async def close_case_without_handover(
    session: AsyncSession,
    case_id: UUID,
    agent_id: UUID,
    reason: str,
    idempotency_key: UUID,
) -> CloseCaseResponse:
    await session.rollback()
    try:
        case = await _locked_case(session, case_id, agent_id)
        key = _key("close", idempotency_key)
        previous = await _history_by_key(session, case_id, key)
        if previous is not None:
            _check_replay(
                previous,
                event_type="case_closed_without_handover",
                agent_id=agent_id,
                reason=reason,
            )
            response = CloseCaseResponse(case_id=case.id, status="closed", revision=case.revision)
            await session.rollback()
            return response
        _ensure_active_case(case)

        reservation = await session.scalar(
            select(Reservation)
            .where(Reservation.case_id == case_id, Reservation.status == "active")
            .with_for_update()
        )
        if reservation is not None:
            item = await session.scalar(
                select(FoundItem).where(FoundItem.id == reservation.found_item_id).with_for_update()
            )
            if item is None or item.status != "reserved":
                raise AppException(
                    409,
                    "RESERVATION_STATE_CONFLICT",
                    "Item reservation state is invalid",
                )
            reservation.status = "cancelled"
            reservation.cancelled_reason = reason
            reservation.cancelled_at = datetime.now(timezone.utc)
            item.status = "free"
            session.add(
                CaseHistory(
                    case_id=case_id,
                    reservation_id=reservation.id,
                    actor_id=agent_id,
                    event_type="reservation_cancelled_on_case_close",
                    idempotency_key=_key("close-cancel", idempotency_key),
                    reason=reason,
                )
            )

        case.status = "closed"
        case.revision += 1
        session.add(
            CaseHistory(
                case_id=case_id,
                actor_id=agent_id,
                event_type="case_closed_without_handover",
                idempotency_key=key,
                reason=reason,
            )
        )
        await session.flush()
        record_event(
            session,
            case_id=case.id,
            event_type="case.status_changed",
            payload={"status": case.status, "revision": case.revision},
        )
        response = CloseCaseResponse(case_id=case.id, status="closed", revision=case.revision)
        await _commit(session)
        return response
    except IntegrityError:
        await session.rollback()
        raise AppException(409, "RESERVATION_CONFLICT", "Reservation state changed") from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise
