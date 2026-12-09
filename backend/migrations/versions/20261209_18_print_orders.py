"""Keep independent print orders for each photo result."""

from alembic import op
import sqlalchemy as sa

revision = "20261209_18"
down_revision = "20261207_17"
branch_labels = None
depends_on = None

ASSETS = ("original_id", "filmstrip_id", "effect_id", "creative_id")


def upgrade():
    op.add_column("print_jobs", sa.Column("copies", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("print_jobs", sa.Column("after_job_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("print_jobs_after_job_id_fkey", "print_jobs", "print_jobs", ["after_job_id"], ["id"])
    op.create_unique_constraint("print_jobs_after_job_id_key", "print_jobs", ["after_job_id"])
    op.create_check_constraint("print_job_copy_count", "print_jobs", "copies BETWEEN 1 AND 10")
    for column in ASSETS:
        op.drop_constraint(f"print_jobs_{column}_key", "print_jobs", type_="unique")
        op.create_index(f"ix_print_jobs_{column}", "print_jobs", [column])


def downgrade():
    # Existing repeat orders deliberately prevent reinstating one order per result.
    for column in ASSETS:
        op.create_unique_constraint(f"print_jobs_{column}_key", "print_jobs", [column])
        op.drop_index(f"ix_print_jobs_{column}", table_name="print_jobs")
    op.drop_constraint("print_job_copy_count", "print_jobs", type_="check")
    op.drop_constraint("print_jobs_after_job_id_key", "print_jobs", type_="unique")
    op.drop_constraint("print_jobs_after_job_id_fkey", "print_jobs", type_="foreignkey")
    op.drop_column("print_jobs", "after_job_id")
    op.drop_column("print_jobs", "copies")
