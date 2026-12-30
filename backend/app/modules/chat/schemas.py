from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class MessageCreateRequest(BaseModel):
    content: str
    client_message_id: UUID

    @field_validator("content")
    @classmethod
    def reject_blank_content(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Message cannot be blank")
        return value


class ChatStreamRequest(MessageCreateRequest):
    pass


class MessageReference(BaseModel):
    message_id: UUID


class TextDelta(BaseModel):
    text: str


class StreamError(BaseModel):
    code: str
    message: str


class PublicMessage(BaseModel, from_attributes=True):
    can_retry: bool = False
    id: UUID
    role: str
    content: str
    stream_status: str
    created_at: datetime
    client_message_id: str | None


class InternalNoteResponse(BaseModel):
    id: UUID
    author_id: UUID
    author_username: str
    content: str
    created_at: datetime
    client_message_id: str | None


class InternalNoteListResponse(BaseModel):
    items: list[InternalNoteResponse]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)
