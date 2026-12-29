from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


UserRole = Literal["passenger", "agent", "admin"]


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    role: UserRole


class LoginResponse(BaseModel):
    expires_in: int = Field(gt=0)
    user: UserResponse
