"""Case-scoped conversion of trusted, ordered message projections."""

from collections.abc import Iterable, Mapping
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.ai.exceptions import AIContextError
from app.ai.schemas import ConversationContext, PublicMessage


class _MessageProjection(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True, strict=True)

    case_id: UUID
    role: Literal["passenger", "agent", "assistant", "system"]
    visibility: Literal["public", "internal"]
    stream_status: Literal["streaming", "completed", "failed", "cancelled"] | None
    content: str = Field(repr=False)


def build_case_context(
    rows: Iterable[Mapping[str, object]], *, expected_case_id: UUID
) -> ConversationContext:
    """Filter before dropping visibility and status. Chat must authorize the case first."""
    if not isinstance(expected_case_id, UUID) or not isinstance(rows, Iterable):
        raise AIContextError()

    messages = []
    try:
        for row in rows:
            if not isinstance(row, Mapping):
                raise AIContextError()
            turn = _MessageProjection.model_validate(dict(row))
            if turn.case_id != expected_case_id:
                raise AIContextError()
            if turn.visibility != "public" or turn.role == "system":
                continue
            if turn.role == "assistant" and turn.stream_status != "completed":
                continue
            messages.append(
                PublicMessage(case_id=turn.case_id, role=turn.role, content=turn.content)
            )
        return ConversationContext(case_id=expected_case_id, messages=tuple(messages))
    except ValidationError:
        # Keep structured validation errors and their input out of exception chains.
        pass
    raise AIContextError()


def validate_case_context(
    context: ConversationContext, *, expected_case_id: UUID
) -> ConversationContext:
    """Check the independent case ID and revalidate even unvalidated model copies."""
    if not isinstance(expected_case_id, UUID) or not isinstance(context, ConversationContext):
        raise AIContextError()
    try:
        snapshot = ConversationContext.model_validate(context)
    except ValidationError:
        pass
    else:
        if snapshot.case_id == expected_case_id:
            return snapshot
    raise AIContextError()
