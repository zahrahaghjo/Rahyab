from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.trips.schemas import TripResponse


class CaseCreateRequest(BaseModel):
    trip_id: UUID
    item_type: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1)
    client_message_id: UUID

    @field_validator("item_type", "description")
    @classmethod
    def reject_blank_values(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Value cannot be blank")
        return value


class OperatorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str


class CaseSummary(BaseModel):
    id: UUID
    tracking_code: str
    trip_id: UUID
    title: str
    item_type: str
    description: str
    status: str
    assigned_operator: OperatorResponse | None
    revision: int
    created_at: datetime
    updated_at: datetime


class CaseDetailResponse(CaseSummary):
    trip: TripResponse


class PersonSummary(BaseModel):
    id: UUID
    username: str


class SupportCaseSummary(CaseSummary):
    passenger: PersonSummary


class SupportCaseDetailResponse(CaseDetailResponse):
    passenger: PersonSummary


class CaseListResponse(BaseModel):
    items: list[CaseSummary]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)


class SupportCaseListResponse(BaseModel):
    items: list[SupportCaseSummary]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)


CaseQueue = Literal["waiting", "assigned", "closed"]


class ClaimCaseRequest(BaseModel):
    idempotency_key: UUID


class AssignCaseRequest(BaseModel):
    agent_id: UUID
    idempotency_key: UUID
    reason: str | None = Field(default=None, min_length=1, max_length=2000)

    @field_validator("reason")
    @classmethod
    def reject_blank_reason(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("Reason cannot be blank")
        return value.strip() if value is not None else None
