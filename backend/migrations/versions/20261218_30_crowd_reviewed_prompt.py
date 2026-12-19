"""Install the user-reviewed complete Crowd Portrait prompt."""

from pathlib import Path
import hashlib

from alembic import op
import sqlalchemy as sa

revision = "20261218_30"
down_revision = "20261214_29"
branch_labels = None
depends_on = None

PROMPT = (Path(__file__).resolve().parents[2] / "app/assets/ai-prompts/crowd-portrait-20261217.prompt.txt").read_text(encoding="utf-8")
assert hashlib.sha256(PROMPT.encode()).hexdigest() == "5119f493913e261a7ffc992da9ed50da87e8fb9e101518583bce34d35f612e71"


def upgrade():
    templates = sa.table("ai_templates", sa.column("id"), sa.column("prompt"))
    op.execute(templates.update().where(templates.c.id == "crowd-portrait").values(prompt=PROMPT))


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
