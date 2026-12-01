"""Mark isolated test data and retain the configuration used by queued work."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from alembic import op

revision = "20261201_13"
down_revision = "20261129_12"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("booth_sessions", "ai_jobs", "ai_usage", "print_jobs"):
        op.add_column(table, sa.Column("is_test", sa.Boolean(), nullable=False, server_default=sa.false()))
    for table in ("booth_sessions", "ai_jobs"):
        op.add_column(table, sa.Column("test_config", JSONB(none_as_null=True)))
    op.add_column("original_photos", sa.Column("source", sa.String(16), nullable=False, server_default="camera"))
    op.add_column("ai_jobs", sa.Column("prompt_version", sa.String(64), nullable=False, server_default="1"))
    op.add_column("print_jobs", sa.Column("test_boot_id", sa.String(36)))


def downgrade():
    op.drop_column("print_jobs", "test_boot_id")
    op.drop_column("ai_jobs", "prompt_version")
    op.drop_column("original_photos", "source")
    for table in ("booth_sessions", "ai_jobs"):
        op.drop_column(table, "test_config")
    for table in ("print_jobs", "ai_usage", "ai_jobs", "booth_sessions"):
        op.drop_column(table, "is_test")
