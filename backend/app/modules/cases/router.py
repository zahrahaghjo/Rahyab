from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.error_schemas import ErrorResponse
from app.database.session import get_session
from app.models.user import User
from app.modules.auth.dependencies import require_roles
from app.modules.cases.schemas import (
    CaseCreateRequest,
    CaseDetailResponse,
    CaseListResponse,
    CaseSummary,
)
from app.modules.cases.service import (
    create_case,
    get_passenger_case,
    list_passenger_cases,
)

router = APIRouter(
    prefix="/cases",
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422)},
)
SessionDependency = Annotated[AsyncSession, Depends(get_session)]
PassengerDependency = Annotated[User, Depends(require_roles("passenger"))]


@router.post("", response_model=CaseSummary, status_code=201)
async def create_case_endpoint(
    payload: CaseCreateRequest,
    session: SessionDependency,
    passenger: PassengerDependency,
) -> CaseSummary:
    return await create_case(session, passenger.id, payload)


@router.get("", response_model=CaseListResponse)
async def list_cases(
    session: SessionDependency,
    passenger: PassengerDependency,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> CaseListResponse:
    return await list_passenger_cases(session, passenger.id, page, page_size)


@router.get("/{case_id}", response_model=CaseDetailResponse)
async def get_case(
    case_id: UUID,
    session: SessionDependency,
    passenger: PassengerDependency,
) -> CaseDetailResponse:
    return await get_passenger_case(session, passenger.id, case_id)
