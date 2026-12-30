from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


def required_text(value: str) -> str:
    if not value.strip():
        raise ValueError("Value cannot be blank")
    return value.strip()


class ReserveRequest(BaseModel):
    case_id: UUID
    found_item_id: UUID
    reason: str = Field(min_length=1, max_length=2000)
    idempotency_key: UUID

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        return required_text(value)


class CancelRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=2000)
    idempotency_key: UUID

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        return required_text(value)


class HandoverRequest(BaseModel):
    idempotency_key: UUID


class CloseCaseRequest(BaseModel):
    status: Literal["closed"]
    reason: str = Field(min_length=1, max_length=2000)
    idempotency_key: UUID

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        return required_text(value)


class ReservationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    found_item_id: UUID
    found_report_id: UUID | None
    case_id: UUID
    case_revision: int = Field(ge=0)
    agent_id: UUID
    status: Literal["active", "cancelled", "delivered"]
    reason: str
    cancelled_reason: str | None
    reserved_at: datetime
    cancelled_at: datetime | None
    delivered_at: datetime | None


class CloseCaseResponse(BaseModel):
    case_id: UUID
    status: Literal["closed"]
    revision: int


class HandoverResponse(BaseModel):
    reservation: ReservationResponse
    case: CloseCaseResponse


class CaseHistoryItem(BaseModel):
    id: UUID
    reservation_id: UUID | None
    event_type: str
    actor_id: UUID | None
    actor_username: str | None
    from_agent_id: UUID | None
    from_agent_username: str | None
    to_agent_id: UUID | None
    to_agent_username: str | None
    reason: str | None
    created_at: datetime


class CaseHistoryResponse(BaseModel):
    items: list[CaseHistoryItem]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)
