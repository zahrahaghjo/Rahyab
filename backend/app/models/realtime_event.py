import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class RealtimeEvent(Base):
    __tablename__ = "realtime_events"

    outbox_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"),
        primary_key=True,
        autoincrement=True,
    )

    event_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        nullable=False,
        default=uuid.uuid4,
    )

    case_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cases.id", ondelete="RESTRICT"),
        nullable=False,
    )

    event_type: Mapped[str] = mapped_column(String(50), nullable=False)

    visibility: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="public",
        server_default="public",
    )

    payload: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    sequence: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    __table_args__ = (
        CheckConstraint(
            "event_type IN ('case.created', 'message.created', 'case.assignment_changed', 'case.status_changed')",
            name="ck_realtime_events_type",
        ),
        CheckConstraint(
            "visibility IN ('public', 'internal')",
            name="ck_realtime_events_visibility",
        ),
        CheckConstraint(
            "sequence IS NULL OR sequence > 0",
            name="ck_realtime_events_sequence_positive",
        ),
        UniqueConstraint("event_id", name="uq_realtime_events_event_id"),
        UniqueConstraint("sequence", name="uq_realtime_events_sequence"),
        Index("ix_realtime_events_case_sequence", "case_id", "sequence"),
        Index("ix_realtime_events_published_at", "published_at"),
    )
