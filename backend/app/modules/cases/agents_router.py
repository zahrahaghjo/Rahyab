from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.error_schemas import ErrorResponse
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles
from app.modules.cases.schemas import OperatorResponse
from app.modules.cases.service import list_agents

router = APIRouter(
    prefix="/agents",
    tags=["Support agents"],
    responses={code: {"model": ErrorResponse} for code in (401, 403)},
)
AgentDependency = Annotated[User, Depends(require_roles("agent"))]


@router.get("", response_model=list[OperatorResponse])
async def support_agents(
    _: AgentDependency, session: SessionDependency
) -> list[OperatorResponse]:
    return await list_agents(session)
