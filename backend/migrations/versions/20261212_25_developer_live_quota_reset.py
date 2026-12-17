"""Keep an audit trail of administrator resets of the live test allowance."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_25"
down_revision = "20261212_24"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "developer_live_quota_resets",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("reset_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("admin_user_id", sa.Uuid(), sa.ForeignKey("admin_users.id"), nullable=False),
    )
    op.create_index("ix_developer_live_quota_resets_reset_at", "developer_live_quota_resets", ["reset_at"])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
