"""Allow case.created realtime events."""

from alembic import op

revision = "f3b8c1d6e2a4"
down_revision = "a8fa6fe7d7a8"
branch_labels = None
depends_on = None

_OLD_TYPES = "event_type IN ('message.created', 'case.assignment_changed', 'case.status_changed')"
_NEW_TYPES = (
    "event_type IN ('case.created', 'message.created', "
    "'case.assignment_changed', 'case.status_changed')"
)


def upgrade() -> None:
    op.drop_constraint("ck_realtime_events_type", "realtime_events", type_="check")
    op.create_check_constraint(
        "ck_realtime_events_type",
        "realtime_events",
        _NEW_TYPES,
    )


def downgrade() -> None:
    op.execute("DELETE FROM realtime_events WHERE event_type = 'case.created'")
    op.drop_constraint("ck_realtime_events_type", "realtime_events", type_="check")
    op.create_check_constraint(
        "ck_realtime_events_type",
        "realtime_events",
        _OLD_TYPES,
    )
