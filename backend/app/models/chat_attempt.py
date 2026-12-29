from uuid import UUID

from sqlalchemy import ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class ChatAttempt(Base):
    """One response per source: a passenger question or an interrupted reply."""

    __tablename__ = "chat_attempts"

    reply_id: Mapped[UUID] = mapped_column(ForeignKey("messages.id"), primary_key=True)
    source_id: Mapped[UUID] = mapped_column(ForeignKey("messages.id"), unique=True)
    question_id: Mapped[UUID] = mapped_column(ForeignKey("messages.id"), index=True)
    assignment_version: Mapped[int] = mapped_column(Integer)
