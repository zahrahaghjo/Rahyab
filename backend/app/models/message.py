
import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    case_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cases.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    sender_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )

    role: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    visibility: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="public",
        server_default="public",
    )

    content: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )

    client_message_id: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    stream_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="completed",
        server_default="completed",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    __table_args__ = (
        CheckConstraint(
            "role IN ('passenger', 'agent', 'assistant', 'system')",
            name="ck_messages_role",
        ),
        CheckConstraint(
            "(role IN ('assistant', 'system') AND sender_id IS NULL) "
            "OR (role IN ('passenger', 'agent') AND sender_id IS NOT NULL)",
            name="ck_messages_sender_role",
        ),
        CheckConstraint(
            "visibility IN ('public', 'internal')",
            name="ck_messages_visibility",
        ),
        CheckConstraint(
            "visibility = 'public' OR role = 'agent'",
            name="ck_messages_internal_agent_only",
        ),
        CheckConstraint(
            "stream_status IN ('streaming', 'completed', 'cancelled', 'failed')",
            name="ck_messages_stream_status",
        ),
        CheckConstraint(
            "role = 'assistant' OR stream_status = 'completed'",
            name="ck_messages_non_assistant_stream_completed",
        ),
        Index(
            "uq_messages_case_client_message",
            "case_id",
            "client_message_id",
            unique=True,
            postgresql_where=text("client_message_id IS NOT NULL"),
        ),
    )
