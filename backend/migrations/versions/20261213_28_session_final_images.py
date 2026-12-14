"""Count distinct explicit final selections and deliveries, excluding prepared previews."""
from alembic import op
import sqlalchemy as sa

revision = "20261213_28"
down_revision = "20261213_27"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("session_final_images",
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("booth_sessions.id"), primary_key=True),
        sa.Column("kind", sa.String(16), primary_key=True),
        sa.Column("asset_id", sa.Uuid(), primary_key=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('original', 'filmstrip', 'effect', 'creative')", name="session_final_image_kind"))


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
