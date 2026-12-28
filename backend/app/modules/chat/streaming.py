from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from .schemas import MessageReference, StreamError, TextDelta


def _frame(event: str, payload: BaseModel) -> bytes:
    # JSON escapes line breaks in model output so they cannot start a new event.
    return f"event: {event}\ndata: {payload.model_dump_json()}\n\n".encode("utf-8")


def message_event(event: Literal["message_start", "message_end"], message_id: UUID) -> bytes:
    return _frame(event, MessageReference(message_id=message_id))


def text_delta(text: str) -> bytes:
    return _frame("text_delta", TextDelta(text=text))


def stream_error(code: str, message: str) -> bytes:
    return _frame("error", StreamError(code=code, message=message))
