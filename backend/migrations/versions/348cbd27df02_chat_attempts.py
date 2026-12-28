"""Link each assistant attempt to its question and unique retry source."""

import sqlalchemy as sa
from alembic import op

revision = "348cbd27df02"
down_revision = "ebc0a947fdd2"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "chat_attempts",
        sa.Column("reply_id", sa.Uuid(), sa.ForeignKey("messages.id"), primary_key=True),
        sa.Column(
            "source_id", sa.Uuid(), sa.ForeignKey("messages.id"), nullable=False, unique=True
        ),
        sa.Column("question_id", sa.Uuid(), sa.ForeignKey("messages.id"), nullable=False),
        sa.Column("assignment_version", sa.Integer(), nullable=False),
    )
    op.create_index("ix_chat_attempts_question_id", "chat_attempts", ["question_id"])


def downgrade():
    op.drop_table("chat_attempts")
