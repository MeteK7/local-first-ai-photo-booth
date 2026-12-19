"""Preserve immutable single-photo birthday name variants."""
from alembic import op
import sqlalchemy as sa
revision = "20261207_17"
down_revision = "20261203_16"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("creative_results", sa.Column("personalized_name", sa.String(32), nullable=False, server_default=""))
    op.drop_constraint("creative_result_one_version", "creative_results", type_="unique")
    op.create_unique_constraint("creative_result_one_version", "creative_results", ["original_id", "treatment", "version", "personalized_name"])

def downgrade():
    # Refuse to discard customer variants if multiple names have been saved.
    op.drop_constraint("creative_result_one_version", "creative_results", type_="unique")
    op.create_unique_constraint("creative_result_one_version", "creative_results", ["original_id", "treatment", "version"])
    op.drop_column("creative_results", "personalized_name")
