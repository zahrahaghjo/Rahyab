import sqlalchemy as sa
from alembic import op

revision = "c34b11d902aa"
down_revision = "b7e4c2a9f1d3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("found_items", sa.Column("merged_into_item_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_found_items_merged_into_item_id_found_items",
        "found_items",
        "found_items",
        ["merged_into_item_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_found_items_merged_into_item_id", "found_items", ["merged_into_item_id"])
    op.create_check_constraint(
        "ck_found_items_no_self_merge",
        "found_items",
        "merged_into_item_id IS NULL OR merged_into_item_id != id",
    )
    op.add_column("found_reports", sa.Column("merged_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("found_reports", sa.Column("merged_by_agent_id", sa.Uuid(), nullable=True))
    op.add_column("found_reports", sa.Column("merge_reason", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_found_reports_merged_by_agent_id_users",
        "found_reports",
        "users",
        ["merged_by_agent_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.execute("UPDATE found_reports SET merged_at = created_at WHERE status = 'merged'")
    op.drop_constraint("ck_found_reports_merge_consistency", "found_reports", type_="check")
    op.create_check_constraint(
        "ck_found_reports_merge_consistency",
        "found_reports",
        "(status = 'merged' AND merged_into_id IS NOT NULL AND merged_at IS NOT NULL) "
        "OR (status = 'active' AND merged_into_id IS NULL AND merged_at IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_found_reports_merge_consistency", "found_reports", type_="check")
    op.create_check_constraint(
        "ck_found_reports_merge_consistency",
        "found_reports",
        "(status = 'merged' AND merged_into_id IS NOT NULL) "
        "OR (status = 'active' AND merged_into_id IS NULL)",
    )
    op.drop_constraint("fk_found_reports_merged_by_agent_id_users", "found_reports", type_="foreignkey")
    op.drop_column("found_reports", "merge_reason")
    op.drop_column("found_reports", "merged_by_agent_id")
    op.drop_column("found_reports", "merged_at")
    op.drop_constraint("ck_found_items_no_self_merge", "found_items", type_="check")
    op.drop_index("ix_found_items_merged_into_item_id", table_name="found_items")
    op.drop_constraint("fk_found_items_merged_into_item_id_found_items", "found_items", type_="foreignkey")
    op.drop_column("found_items", "merged_into_item_id")
