from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.error_schemas import ErrorResponse
from app.database.session import get_session
from app.models.user import User
from app.modules.auth.dependencies import CurrentUser, require_roles
from app.modules.cases.schemas import (
    AssignCaseRequest,
    CaseQueue,
    CaseCreateRequest,
    CaseDetailResponse,
    CaseListResponse,
    CaseSummary,
    ClaimCaseRequest,
    SupportCaseDetailResponse,
    SupportCaseListResponse,
)
from app.modules.cases.service import (
    assign_case,
    claim_case,
    create_case,
    get_passenger_case,
    get_support_case,
    list_passenger_cases,
    list_support_cases,
)

router = APIRouter(
    prefix="/cases",
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422)},
)
SessionDependency = Annotated[AsyncSession, Depends(get_session)]
PassengerDependency = Annotated[User, Depends(require_roles("passenger"))]
AgentDependency = Annotated[User, Depends(require_roles("agent"))]
AdminDependency = Annotated[User, Depends(require_roles("admin"))]


@router.post("", response_model=CaseSummary, status_code=201)
async def create_case_endpoint(
    payload: CaseCreateRequest,
    session: SessionDependency,
    passenger: PassengerDependency,
) -> CaseSummary:
    return await create_case(session, passenger.id, payload)


@router.get("", response_model=SupportCaseListResponse | CaseListResponse)
async def list_cases(
    session: SessionDependency,
    user: CurrentUser,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
    queue: CaseQueue | None = None,
    tracking_code: Annotated[str | None, Query(max_length=50)] = None,
    item_type: Annotated[str | None, Query(max_length=100)] = None,
) -> SupportCaseListResponse | CaseListResponse:
    if user.role == "passenger":
        return await list_passenger_cases(session, user.id, page, page_size)
    return await list_support_cases(
        session,
        actor=user,
        queue=queue,
        tracking_code=tracking_code,
        item_type=item_type,
        page=page,
        page_size=page_size,
    )


@router.get("/{case_id}", response_model=SupportCaseDetailResponse | CaseDetailResponse)
async def get_case(
    case_id: UUID,
    session: SessionDependency,
    user: CurrentUser,
) -> SupportCaseDetailResponse | CaseDetailResponse:
    if user.role == "passenger":
        return await get_passenger_case(session, user.id, case_id)
    return await get_support_case(session, case_id)


@router.post("/{case_id}/claim", response_model=CaseSummary)
async def claim_case_endpoint(
    case_id: UUID,
    payload: ClaimCaseRequest,
    session: SessionDependency,
    agent: AgentDependency,
) -> CaseSummary:
    return await claim_case(
        session,
        case_id=case_id,
        agent=agent,
        idempotency_key=payload.idempotency_key,
    )


@router.post("/{case_id}/assign", response_model=CaseSummary)
async def assign_case_endpoint(
    case_id: UUID,
    payload: AssignCaseRequest,
    session: SessionDependency,
    admin: AdminDependency,
) -> CaseSummary:
    return await assign_case(
        session,
        case_id=case_id,
        target_agent_id=payload.agent_id,
        actor=admin,
        idempotency_key=payload.idempotency_key,
        reason=payload.reason,
    )
