"""Remove the Limited Edition prompt's external studio and print margins."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_24"
down_revision = "20261212_23"
branch_labels = None
depends_on = None

OLD_FRAMING = (
    "Photograph the entire package from a frontal or gentle three-quarter viewpoint against a clean, "
    "unobtrusive studio background. Keep the complete package, all figures, every accessory and the title "
    "comfortably within the image boundaries and print margins."
)
NEW_FRAMING = (
    "Photograph the package straight-on with its outer frame filling the image edge-to-edge. "
    "Match the packaging proportions to the selected portrait or landscape canvas. Align the straight "
    "outer edges with the canvas boundaries, preserving background only at the natural rounded corners. "
    "Keep all figures, feet, accessories, hanging slot and lettering fully visible inside the package. "
    "Use internal design spacing without adding an external studio border or print margin."
)


def upgrade():
    # Replace only the shipped wording; preserve operator edits and saved job snapshots.
    op.execute(sa.text("""
        UPDATE ai_templates
        SET prompt = replace(prompt, :old_framing, :new_framing)
        WHERE id = 'limited-edition'
    """).bindparams(old_framing=OLD_FRAMING, new_framing=NEW_FRAMING))


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
