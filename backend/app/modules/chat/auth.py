"""Temporary passenger identity dependency until shared auth lands."""

from uuid import UUID

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy import select

from app.core.config import settings
from app.core.exceptions import AppException
from app.database.session import SessionLocal
from app.models.user import User


async def passenger_id(
    credentials: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False)),
) -> UUID:
    unauthorized = HTTPException(
        401, "Authentication required", headers={"WWW-Authenticate": "Bearer"}
    )
    if not credentials:
        raise unauthorized
    if not settings.jwt_secret or settings.jwt_secret == "development-only-change-this-secret":
        raise AppException(503, "AUTH_NOT_CONFIGURED", "Configure a private JWT secret.")
    try:
        claims = jwt.decode(
            credentials.credentials,
            settings.jwt_secret,
            algorithms=["HS256"],
            options={"require_exp": True, "require_sub": True},
        )
        user_id = UUID(claims["sub"])
    except (JWTError, ValueError, TypeError, AttributeError):
        raise unauthorized from None
    async with SessionLocal() as session:
        role = await session.scalar(select(User.role).where(User.id == user_id))
    if not role:
        raise unauthorized
    if role != "passenger":
        raise AppException(403, "FORBIDDEN", "Passenger access required")
    return user_id
