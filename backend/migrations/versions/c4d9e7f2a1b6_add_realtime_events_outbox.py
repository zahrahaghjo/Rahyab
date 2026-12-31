"""Add transactional realtime event outbox."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c4d9e7f2a1b6"
down_revision = "b7e4c2a9f1d3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "realtime_events",
        sa.Column("outbox_id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("case_id", sa.Uuid(), nullable=False),
        sa.Column("event_type", sa.String(length=50), nullable=False),
        sa.Column(
            "visibility",
            sa.String(length=20),
            server_default="public",
            nullable=False,
        ),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("sequence", sa.BigInteger(), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "event_type IN ('message.created', 'case.assignment_changed', 'case.status_changed')",
            name="ck_realtime_events_type",
        ),
        sa.CheckConstraint(
            "visibility IN ('public', 'internal')",
            name="ck_realtime_events_visibility",
        ),
        sa.CheckConstraint(
            "sequence IS NULL OR sequence > 0",
            name="ck_realtime_events_sequence_positive",
        ),
        sa.ForeignKeyConstraint(["case_id"], ["cases.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("outbox_id"),
        sa.UniqueConstraint("event_id", name="uq_realtime_events_event_id"),
        sa.UniqueConstraint("sequence", name="uq_realtime_events_sequence"),
    )
    op.create_index(
        "ix_realtime_events_case_sequence",
        "realtime_events",
        ["case_id", "sequence"],
    )
    op.create_index(
        "ix_realtime_events_published_at",
        "realtime_events",
        ["published_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_realtime_events_published_at", table_name="realtime_events")
    op.drop_index("ix_realtime_events_case_sequence", table_name="realtime_events")
    op.drop_table("realtime_events")
