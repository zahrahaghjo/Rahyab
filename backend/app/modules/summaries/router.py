from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.core.error_schemas import ErrorResponse
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles

from . import service
from .schemas import (
    GenerateRequest,
    RegenerateRequest,
    SummaryPatch,
    SummaryResponse,
    SummaryReview,
)

AgentDependency = Annotated[User, Depends(require_roles("agent"))]
router = APIRouter(
    prefix="/cases/{case_id}/summary",
    tags=["Support summaries"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
)


@router.post("", response_model=SummaryResponse, status_code=201)
async def create_summary(
    case_id: UUID,
    agent: AgentDependency,
    session: SessionDependency,
    response: Response,
    body: GenerateRequest | RegenerateRequest = GenerateRequest(),
) -> SummaryResponse:
    response.headers["Cache-Control"] = "no-store"
    expected = body.expected_version if isinstance(body, RegenerateRequest) else None
    return await service.create_summary(session, case_id, agent.id, expected_version=expected)


@router.get("", response_model=SummaryResponse)
async def get_summary(
    case_id: UUID, agent: AgentDependency, session: SessionDependency, response: Response
) -> SummaryResponse:
    response.headers["Cache-Control"] = "no-store"
    return await service.get_summary(session, case_id, agent.id)


@router.patch("", response_model=SummaryResponse)
async def edit_summary(
    case_id: UUID,
    body: SummaryPatch,
    agent: AgentDependency,
    session: SessionDependency,
    response: Response,
) -> SummaryResponse:
    response.headers["Cache-Control"] = "no-store"
    return await service.mutate_summary(session, case_id, agent.id, body)


@router.post("/review", response_model=SummaryResponse)
async def review_summary(
    case_id: UUID,
    body: SummaryReview,
    agent: AgentDependency,
    session: SessionDependency,
    response: Response,
) -> SummaryResponse:
    response.headers["Cache-Control"] = "no-store"
    return await service.mutate_summary(session, case_id, agent.id, body)
