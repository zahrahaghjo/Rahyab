from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.ai.schemas import SummaryResult


class GenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


ExpectedVersion = Annotated[int, Field(strict=True, gt=0)]


class DraftUpdate(SummaryResult, revalidate_instances="always"):
    """Complete draft text and the summary version observed by the caller."""

    expected_version: ExpectedVersion


class SummaryResponse(SummaryResult):
    id: UUID
    case_id: UUID
    source_message_count: int = Field(ge=0)
    version: int = Field(ge=0)
    status: Literal["draft", "approved", "rejected", "stale"]
    created_at: datetime
    updated_at: datetime
    reviewed_at: datetime | None
