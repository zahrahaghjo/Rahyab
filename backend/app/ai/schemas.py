"""Internal contracts for authorized conversation data and model calls."""

from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class _AIModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, hide_input_in_errors=True, allow_inf_nan=False
    )


NonBlankText = Annotated[str, Field(pattern=r"^[^\x00]*[^\s\x00][^\x00]*$")]


class PublicMessage(_AIModel, revalidate_instances="always"):
    """A public turn selected by the authorized data loader."""

    case_id: UUID
    role: Literal["passenger", "agent", "assistant"]
    content: NonBlankText = Field(repr=False)


class ConversationContext(_AIModel, revalidate_instances="always"):
    """A snapshot of one case in conversation order."""

    case_id: UUID
    messages: tuple[PublicMessage, ...]

    @model_validator(mode="after")
    def check_case_ids(self) -> Self:
        if any(message.case_id != self.case_id for message in self.messages):
            raise ValueError("All messages must belong to the requested case.")
        return self


class ModelMessage(_AIModel, revalidate_instances="always"):
    """Provider input. Only trusted application instructions may use system."""

    role: Literal["system", "user", "assistant"]
    content: NonBlankText = Field(repr=False)


class SummaryResult(_AIModel):
    """Generated content before support review or persistence."""

    item_specifications: NonBlankText = Field(repr=False)
    missing_information: NonBlankText = Field(repr=False)
    suggested_question: NonBlankText = Field(repr=False)


class GenerationMetrics(_AIModel):
    """Per-generation measurements. Latency is absent before the first delta."""

    first_delta_ms: float | None = Field(default=None, ge=0)
    total_duration_ms: float = Field(ge=0)
    request_count: int = Field(ge=0, strict=True)
    input_tokens: int = Field(ge=0, strict=True)
    output_tokens: int = Field(ge=0, strict=True)
    status: Literal["streaming", "completed", "cancelled", "failed"]
