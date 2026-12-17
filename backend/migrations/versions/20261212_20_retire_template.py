"""Remove a retired theme from the catalog without deleting saved customer results."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_20"
down_revision = "20261211_19"
branch_labels = None
depends_on = None


def upgrade():
    # Referenced template IDs must remain for the saved jobs' foreign keys.
    # Remove their configuration; new installations never seed this template.
    op.execute(sa.text("""
        UPDATE ai_templates
        SET enabled = false, name = 'Retired effect', name_tr = '',
            description = '', prompt = '', thumbnail = ''
        WHERE id = 'one-in-a-million'
    """))
    op.execute(sa.text("""
        DELETE FROM ai_templates
        WHERE id = 'one-in-a-million'
          AND NOT EXISTS (SELECT 1 FROM ai_jobs WHERE template_id = ai_templates.id)
    """))


def downgrade():
    # Retiring configuration does not alter the schema or existing saved jobs.
    # Do not restore the removed theme or its generation instructions.
    pass
