"""Snapshot an optional immutable style-reference input on AI jobs."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_22"
down_revision = "20261212_21"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("ai_jobs", sa.Column("reference_sha256", sa.String(64), nullable=True))


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
