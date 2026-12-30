from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.error_schemas import ErrorResponse
from app.core.exceptions import AppException
from app.database.session import get_session
from app.models.user import User
from app.modules.auth.dependencies import CurrentUser, require_roles
from app.modules.cases.schemas import (
    AgentCaseDetail,
    AgentCaseListResponse,
    AssignRequest,
    CaseCreateRequest,
    CaseDetailResponse,
    CaseListResponse,
    CaseSummary,
    ClaimRequest,
    EscalateRequest,
)
from app.modules.cases.service import (
    assign_case,
    claim_case,
    create_case,
    escalate_case,
    get_agent_case,
    get_passenger_case,
    list_agent_cases,
    list_passenger_cases,
)

router = APIRouter(
    prefix="/cases",
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422)},
)
SessionDependency = Annotated[AsyncSession, Depends(get_session)]
PassengerDependency = Annotated[User, Depends(require_roles("passenger"))]
AgentDependency = Annotated[User, Depends(require_roles("agent"))]


@router.post("", response_model=CaseSummary, status_code=201)
async def create_case_endpoint(
    payload: CaseCreateRequest,
    session: SessionDependency,
    passenger: PassengerDependency,
) -> CaseSummary:
    return await create_case(session, passenger.id, payload)


@router.get("", response_model=CaseListResponse | AgentCaseListResponse)
async def list_cases(
    session: SessionDependency,
    user: CurrentUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
    queue: Annotated[str | None, Query()] = None,
    q: Annotated[str | None, Query()] = None,
    item_type: Annotated[str | None, Query()] = None,
) -> CaseListResponse | AgentCaseListResponse:
    if user.role == "passenger":
        return await list_passenger_cases(session, user.id, page, page_size)
    if user.role == "agent":
        return await list_agent_cases(
            session,
            user.id,
            page,
            page_size,
            queue=queue,
            tracking_code=q,
            item_type=item_type,
        )
    raise AppException(403, "FORBIDDEN", "You do not have permission to access this resource")


@router.get("/{case_id}", response_model=CaseDetailResponse | AgentCaseDetail)
async def get_case(
    case_id: UUID,
    session: SessionDependency,
    user: CurrentUser,
) -> CaseDetailResponse | AgentCaseDetail:
    if user.role == "passenger":
        return await get_passenger_case(session, user.id, case_id)
    if user.role == "agent":
        return await get_agent_case(session, case_id)
    raise AppException(403, "FORBIDDEN", "You do not have permission to access this resource")


@router.post("/{case_id}/claim", response_model=AgentCaseDetail)
async def claim_case_endpoint(
    case_id: UUID,
    session: SessionDependency,
    agent: AgentDependency,
    body: ClaimRequest | None = None,
) -> AgentCaseDetail:
    payload = body or ClaimRequest()
    return await claim_case(
        session,
        case_id,
        agent.id,
        reason=payload.reason,
        idempotency_key=payload.idempotency_key,
    )


@router.post("/{case_id}/assign", response_model=AgentCaseDetail)
async def assign_case_endpoint(
    case_id: UUID,
    body: AssignRequest,
    session: SessionDependency,
    agent: AgentDependency,
) -> AgentCaseDetail:
    return await assign_case(session, case_id, agent.id, body)


@router.post("/{case_id}/escalate", response_model=CaseSummary)
async def escalate_case_endpoint(
    case_id: UUID,
    session: SessionDependency,
    passenger: PassengerDependency,
    body: EscalateRequest | None = None,
) -> CaseSummary:
    payload = body or EscalateRequest()
    return await escalate_case(
        session,
        case_id,
        passenger.id,
        reason=payload.reason,
        idempotency_key=payload.idempotency_key,
    )
