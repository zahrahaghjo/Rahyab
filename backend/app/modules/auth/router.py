from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import get_session
from app.models.user import User
from app.core.config import settings
from app.modules.auth.dependencies import CurrentUser, validate_request_origin
from app.modules.auth.schemas import LoginRequest, LoginResponse, UserResponse
from app.modules.auth.service import login


router = APIRouter(prefix="/auth")
SessionDependency = Annotated[AsyncSession, Depends(get_session)]


@router.post("/login", response_model=LoginResponse)
async def login_endpoint(
    payload: LoginRequest,
    request: Request,
    response: Response,
    session: SessionDependency,
) -> LoginResponse:
    validate_request_origin(request)
    access_token, login_response = await login(session, payload.username, payload.password)
    response.delete_cookie(
        key=settings.auth_cookie_name,
        path="/",
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite="lax",
    )
    response.set_cookie(
        key=settings.auth_cookie_name,
        value=access_token,
        max_age=settings.access_token_expire_seconds,
        path="/api/v1",
        secure=settings.auth_cookie_secure,
        httponly=True,
        samesite="lax",
    )
    return login_response


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout_endpoint(request: Request, response: Response) -> Response:
    validate_request_origin(request)
    for path in ("/", "/api/v1"):
        response.delete_cookie(
            key=settings.auth_cookie_name,
            path=path,
            secure=settings.auth_cookie_secure,
            httponly=True,
            samesite="lax",
        )
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=UserResponse)
async def current_user_endpoint(user: CurrentUser) -> User:
    return user
