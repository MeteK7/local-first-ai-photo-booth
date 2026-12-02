"""Reference existing originals when reusing a previous capture in test mode."""

import sqlalchemy as sa
from alembic import op

revision = "20261202_15"
down_revision = "20261201_14"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("original_photos", sa.Column("storage_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("original_photo_storage", "original_photos", "original_photos", ["storage_id"], ["id"])
    op.create_check_constraint("original_photo_storage_reference", "original_photos",
                               "storage_id IS NULL OR (source = 'previous' AND storage_id <> id)")


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
