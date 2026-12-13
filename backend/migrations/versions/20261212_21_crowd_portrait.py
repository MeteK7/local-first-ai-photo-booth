"""Add the independent Crowd Portrait catalog entry."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_21"
down_revision = "20261212_20"
branch_labels = None
depends_on = None

PROMPT = """Create a photorealistic aerial photograph of thousands of naturally clothed people gathered across a large, flat, pale outdoor plaza. Their collective positions and clothing colours recreate every subject in the supplied photograph.

Preserve each subject's recognizable facial features, expression, hairstyle, clothing, accessories, pose, proportions and position relative to the other subjects. Preserve all subjects, whether the source contains one person, a couple or a group. Replace the original background with the open plaza.

Construct every visible part of the likeness entirely from individual human figures. Apparent skin texture, eyes, lips, hair, fabric and accessories must emerge from the people and their arrangement. No actual skin surface, underlying photograph, painted portrait or full-sized human figure forms any part of the likeness.

Balance faithful photographic detail with clearly recognizable individual people. Use figures small enough to describe fine facial features, yet distinct enough that closer inspection reveals heads, bodies, clothing, varied orientations and individual shadows. Build tonal transitions through clothing colours, subtle spacing and natural density variations.

Use a high, slightly oblique aerial viewpoint, realistic daylight, coherent perspective and sharp photographic detail. Keep the overall likeness immediately readable and all subjects comfortably inside the requested frame.

Let the formation dissolve organically into scattered people across the surrounding ground. The gathering should feel informal and naturally varied, without regimented rows, identical repeated figures or everyone facing the camera. From a distance, the original subjects should be recognizable; close up, the entire likeness should resolve into people."""


def upgrade():
    templates = sa.table("ai_templates", sa.column("id"), sa.column("name"), sa.column("name_tr"),
                         sa.column("description"), sa.column("prompt"), sa.column("thumbnail"), sa.column("enabled"))
    op.bulk_insert(templates, [{
        "id": "crowd-portrait", "name": "Crowd Portrait", "name_tr": "Kalabalıktan Portre",
        "description": "Your likeness formed entirely by thousands of individual people.",
        "prompt": PROMPT, "thumbnail": "crowd-portrait.svg", "enabled": True,
    }])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
