
import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,ForeignKey,String,Text,Uuid,func)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class CaseHistory(Base):
    __tablename__ = "case_history"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,default=uuid.uuid4)

    case_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cases.id", ondelete="RESTRICT"),
        nullable=False,index=True)

    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    event_type: Mapped[str] = mapped_column(
        String(100), nullable=False)

    reason: Mapped[str | None] = mapped_column(
        Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(),nullable=False)
