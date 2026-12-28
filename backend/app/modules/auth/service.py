from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AppException
from app.models.user import User
from app.modules.auth.schemas import LoginResponse
from app.modules.auth.security import create_access_token, verify_password


async def login(session: AsyncSession, username: str, password: str) -> tuple[str, LoginResponse]:
    result = await session.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()
    if user is None or not verify_password(password, user.password_hash):
        raise AppException(401, "INVALID_CREDENTIALS", "Username or password is incorrect")

    return (
        create_access_token(user.id),
        LoginResponse(expires_in=settings.access_token_expire_seconds, user=user),
    )
