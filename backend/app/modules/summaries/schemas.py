from datetime import datetime, timezone
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from pydantic.json_schema import SkipJsonSchema

from app.ai.schemas import NonBlankText, SummaryResult


class GenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


ExpectedVersion = Annotated[int, Field(strict=True, gt=0)]


class DraftUpdate(SummaryResult, revalidate_instances="always"):
    """Complete draft text and the summary version observed by the caller."""

    expected_version: ExpectedVersion


class MutationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, hide_input_in_errors=True)

    expected_version: ExpectedVersion


class RegenerateRequest(MutationRequest):
    regenerate: Literal[True]

    @field_validator("regenerate", mode="before")
    @classmethod
    def explicit_intent(cls, value: object) -> bool:
        if value is not True:
            raise ValueError("Explicit regeneration required")
        return True


PatchText = NonBlankText | SkipJsonSchema[None]


class SummaryPatch(MutationRequest):
    model_config = ConfigDict(json_schema_extra={"minProperties": 2})

    item_specifications: PatchText = Field(default_factory=lambda: None, repr=False)
    missing_information: PatchText = Field(default_factory=lambda: None, repr=False)
    suggested_question: PatchText = Field(default_factory=lambda: None, repr=False)

    @model_validator(mode="after")
    def validate_changes(self) -> Self:
        fields = self.model_fields_set - {"expected_version"}
        if not fields or any(getattr(self, name) is None for name in fields):
            raise ValueError("Provide at least one editable field and omit unchanged fields")
        return self


class SummaryReview(MutationRequest):
    decision: Literal["approved", "rejected"]


class SummaryResponse(SummaryResult):
    id: UUID
    case_id: UUID
    is_stale: bool
    source_message_count: int = Field(ge=0)
    version: int = Field(ge=0)
    status: Literal["draft", "approved", "rejected", "stale"]
    created_at: datetime
    updated_at: datetime
    reviewed_at: datetime | None

    @field_validator("reviewed_at")
    @classmethod
    def review_time_utc(cls, value: datetime | None) -> datetime | None:
        # SQLite drops the offset on round trips of UTC timestamps.
        if value is not None and value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value
