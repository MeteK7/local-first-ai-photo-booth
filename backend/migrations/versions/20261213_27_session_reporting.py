"""Preserve customer session metadata and durable operational outcomes."""

from alembic import op
import sqlalchemy as sa

revision = "20261213_27"
down_revision = "20261213_26"
branch_labels = None
depends_on = None


def upgrade():
    # Deliberately nullable: do not invent language or tracking for older sessions.
    op.add_column("booth_sessions", sa.Column("reporting_version", sa.Integer(), nullable=True))
    op.add_column("booth_sessions", sa.Column("interface_locale", sa.String(2), nullable=True))
    op.add_column("booth_sessions", sa.Column("final_asset_id", sa.Uuid(), nullable=True))
    op.add_column("booth_sessions", sa.Column("final_asset_kind", sa.String(16), nullable=True))
    op.create_table(
        "session_operations",
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("booth_sessions.id"), primary_key=True),
        sa.Column("operation", sa.String(16), primary_key=True),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("operation IN ('photography', 'printing', 'qr', 'cloud')", name="session_operation_kind"),
        sa.CheckConstraint("state IN ('pending', 'successful', 'failed')", name="session_operation_state"),
    )
    op.create_index("ix_customer_sessions_started_id", "booth_sessions", ["started_at", "id"],
                    postgresql_where=sa.text("is_test = false"))
    op.create_index("ix_ai_jobs_original_created", "ai_jobs", ["original_id", "created_at"])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
