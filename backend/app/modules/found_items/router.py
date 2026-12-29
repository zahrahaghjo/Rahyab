from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.error_schemas import ErrorResponse
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles
from app.modules.found_items import service
from app.modules.found_items.schemas import FoundItemCreateRequest, FoundItemCreatedResponse

AgentDependency = Annotated[User, Depends(require_roles("agent"))]

router = APIRouter(
    prefix="/found-items",
    tags=["Found items"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422)},
)


@router.post("", response_model=FoundItemCreatedResponse, status_code=201)
async def create_found_item(
    body: FoundItemCreateRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> FoundItemCreatedResponse:
    return await service.create_found_item(session, body)
