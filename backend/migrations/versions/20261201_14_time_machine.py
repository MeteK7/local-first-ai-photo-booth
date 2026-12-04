"""Add the Time Machine theme and retain each generated photo's selected year."""

import sqlalchemy as sa
from alembic import op

revision = "20261201_14"
down_revision = "20261201_13"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("ai_jobs", sa.Column("year", sa.Integer(), nullable=True))
    op.create_check_constraint("ai_job_year", "ai_jobs",
                               "year IS NULL OR (template_id = 'time-machine' AND year >= 1920)")
    templates = sa.table("ai_templates", sa.column("id"), sa.column("name"), sa.column("name_tr"),
                         sa.column("description"), sa.column("prompt"), sa.column("thumbnail"), sa.column("enabled"))
    op.bulk_insert(templates, [{
        "id": "time-machine", "name": "Time Machine", "name_tr": "Zaman Makinesi",
        "description": "Travel through photographic eras with an adjustable year.",
        "prompt": "Create an authentic photographic portrait from the selected year, with period-appropriate styling. ",
        "thumbnail": "time-machine.svg", "enabled": True,
    }])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
