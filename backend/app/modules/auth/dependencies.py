from typing import Annotated

from fastapi import Depends, Request
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AppException
from app.database.session import get_session
from app.models.user import User
from app.modules.auth.security import decode_access_token


SessionDependency = Annotated[AsyncSession, Depends(get_session)]


def validate_request_origin(request: Request) -> None:
    if request.method not in {"POST", "PUT", "PATCH", "DELETE"}:
        return
    if request.headers.get("origin") not in settings.cors_origins:
        raise AppException(403, "CSRF_VALIDATION_FAILED", "Request origin is not allowed")


async def get_current_user(
    request: Request,
    session: SessionDependency,
) -> User:
    validate_request_origin(request)
    token = request.cookies.get(settings.auth_cookie_name)
    if token is None:
        raise AppException(401, "UNAUTHORIZED", "Authentication is required")

    try:
        user_id = decode_access_token(token)
    except (JWTError, KeyError, TypeError, ValueError):
        raise AppException(401, "UNAUTHORIZED", "Invalid or expired access token") from None

    result = await session.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise AppException(401, "UNAUTHORIZED", "Invalid or expired access token")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_roles(*allowed_roles: str):
    async def check_role(user: CurrentUser) -> User:
        if user.role not in allowed_roles:
            raise AppException(403, "FORBIDDEN", "You do not have permission to access this resource")
        return user

    return check_role
