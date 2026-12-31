from datetime import datetime, timedelta, timezone
from uuid import UUID

from jose import jwt
from pwdlib import PasswordHash
from pwdlib.exceptions import HashVerificationError, UnknownHashError

from app.core.config import settings


password_hash = PasswordHash.recommended()
ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return password_hash.verify(password, hashed_password)
    except (HashVerificationError, UnknownHashError, ValueError, TypeError):
        return False


def create_access_token(user_id: UUID) -> str:
    issued_at = datetime.now(timezone.utc)
    expires_at = issued_at + timedelta(seconds=settings.access_token_expire_seconds)
    return jwt.encode(
        {"sub": str(user_id), "iat": issued_at, "exp": expires_at},
        settings.jwt_secret,
        algorithm=ALGORITHM,
    )


def decode_access_token(token: str) -> UUID:
    payload = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[ALGORITHM],
        options={"require_exp": True, "require_sub": True},
    )
    return UUID(payload["sub"])


def access_token_expiry(token: str) -> datetime:
    payload = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[ALGORITHM],
        options={"require_exp": True, "require_sub": True},
    )
    return datetime.fromtimestamp(payload["exp"], tz=timezone.utc)
