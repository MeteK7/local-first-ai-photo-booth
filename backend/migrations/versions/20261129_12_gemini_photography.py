"""Extend saved AI jobs for consent, regeneration and content-free usage accounting."""

import sqlalchemy as sa
from alembic import op

revision = "20261129_12"
down_revision = "20261120_11"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("ai_templates", sa.Column("name_tr", sa.String(80), server_default="", nullable=False))
    op.add_column("ai_templates", sa.Column("thumbnail", sa.String(100), server_default="", nullable=False))
    op.drop_constraint("ai_job_one_result", "ai_jobs", type_="unique")
    for column in (
        sa.Column("request_id", sa.Uuid()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("deadline_at", sa.DateTime(timezone=True)),
        sa.Column("model", sa.String(100)),
        sa.Column("aspect_ratio", sa.String(4)),
        sa.Column("image_size", sa.String(4)),
        sa.Column("error_code", sa.String(24)),
        sa.Column("consent_version", sa.String(64)),
    ):
        op.add_column("ai_jobs", column)
    op.create_unique_constraint("ai_job_request", "ai_jobs", ["request_id"])
    op.create_table("ai_usage",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("job_id", sa.Uuid(), sa.ForeignKey("ai_jobs.id"), nullable=False),
        sa.Column("provider", sa.String(64), nullable=False),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("outcome", sa.String(24), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=False),
        sa.Column("output_tokens", sa.Integer(), nullable=False),
    )
    op.create_index("ix_ai_usage_started_at", "ai_usage", ["started_at"])
    templates = sa.table("ai_templates", sa.column("id"), sa.column("name"), sa.column("name_tr"),
                         sa.column("description"), sa.column("prompt"), sa.column("thumbnail"), sa.column("enabled"))
    identity = ("Keep the person's face, identity, skin tone, age and expression recognisable. "
                "Never imitate real or famous people's likenesses. ")
    themes = [
        ("superhero", "Superhero", "Süper kahraman", "Original superhero outfit with a flowing cape on a cinematic city rooftop; no existing characters."),
        ("scientist", "Scientist", "Bilim insanı", "A curious scientist in a bright futuristic laboratory, with a lab coat and colourful experiments."),
        ("astronaut", "Astronaut", "Astronot", "An astronaut in an original space suit on a moon base with Earth in the sky; visor open so the face is visible."),
        ("red-carpet", "Red-carpet look", "Kırmızı halı", "An elegant red-carpet premiere portrait in a tailored formal outfit, with soft flash lighting and no celebrity references."),
        ("tiny-world", "Giant in a tiny world", "Minik dünyada dev", "A playful giant person in a miniature toy town, holding a comically tiny umbrella, with cheerful photographic lighting."),
    ]
    op.bulk_insert(templates, [{"id": key, "name": en, "name_tr": tr, "description": en,
                               "prompt": identity + prompt, "thumbnail": key + ".svg", "enabled": True}
                              for key, en, tr, prompt in themes])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
