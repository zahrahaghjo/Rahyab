from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.core.error_schemas import ErrorResponse
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles
from app.modules.reservations import service
from app.modules.reservations.schemas import (
    CaseHistoryResponse,
    CloseCaseResponse,
    CloseCaseRequest,
    HandoverRequest,
    HandoverResponse,
    CancelRequest,
    ReservationResponse,
    ReserveRequest,
)

AgentDependency = Annotated[User, Depends(require_roles("agent"))]
SupportReaderDependency = Annotated[User, Depends(require_roles("agent", "admin"))]

router = APIRouter(
    tags=["Reservations"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422)},
)


@router.post("/reservations", response_model=ReservationResponse, status_code=201)
async def reserve(
    body: ReserveRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> ReservationResponse:
    return await service.reserve(
        session,
        agent.id,
        body.case_id,
        body.found_item_id,
        body.reason,
        body.idempotency_key,
    )


@router.get("/reservations/{reservation_id}", response_model=ReservationResponse)
async def get_reservation(
    reservation_id: UUID,
    agent: AgentDependency,
    session: SessionDependency,
) -> ReservationResponse:
    return await service.get_reservation(session, reservation_id, agent.id)


@router.post(
    "/reservations/{reservation_id}/cancel",
    response_model=ReservationResponse,
)
async def cancel(
    reservation_id: UUID,
    body: CancelRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> ReservationResponse:
    return await service.cancel(
        session,
        agent.id,
        reservation_id,
        body.reason,
        body.idempotency_key,
    )


@router.post(
    "/reservations/{reservation_id}/handover",
    response_model=HandoverResponse,
)
async def handover(
    reservation_id: UUID,
    body: HandoverRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> HandoverResponse:
    return await service.handover(
        session,
        agent.id,
        reservation_id,
        body.idempotency_key,
    )


@router.get("/cases/{case_id}/history", response_model=CaseHistoryResponse)
async def case_history(
    case_id: UUID,
    reader: SupportReaderDependency,
    session: SessionDependency,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> CaseHistoryResponse:
    return await service.history(
        session,
        case_id,
        reader.id,
        page,
        page_size,
        is_admin=reader.role == "admin",
    )


@router.patch("/cases/{case_id}/status", response_model=CloseCaseResponse)
async def close_case(
    case_id: UUID,
    body: CloseCaseRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> CloseCaseResponse:
    return await service.close_case_without_handover(
        session,
        case_id,
        agent.id,
        body.reason,
        body.idempotency_key,
    )
