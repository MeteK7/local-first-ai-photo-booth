"""Add the independent Coffee Cup Adventure catalog entry."""

from alembic import op
import sqlalchemy as sa

revision = "20261213_26"
down_revision = "20261212_25"
branch_labels = None
depends_on = None

PROMPT = """Create one playful, surreal yet photorealistic macro photograph of every person in the source photograph as a genuinely miniaturized human exploring an oversized coffee-world environment on a cafe table.

Preserve each person's recognizable facial identity, age, facial features, hairstyle, skin tone, natural body proportions, clothing and visible personal accessories. Reduce their physical scale without changing their human anatomy or natural skin and fabric textures. Adapt poses and body positioning naturally for believable interaction with the environment. For a cropped source photograph, complete only the missing body areas conservatively with clothing consistent with the visible outfit.

Make a giant coffee cup a central visual anchor. Creatively choose a coherent composition: sitting on its saucer, leaning against its enormous handle, sitting securely on its rim, or exploring the nearby tabletop among oversized coffee beans, sugar cubes, cookies, croissants or teaspoons. These are alternatives and optional supporting objects, not a checklist to include in every image.

Vary the cup's design, cafe setting, object arrangement, pose, viewpoint and framing across generations. Maintain convincing miniature proportions and consistent scale between all subjects and objects. Use warm natural cafe lighting, realistic ceramic glaze, coffee reflections, food textures, contact shadows and physically plausible support and contact.

Use photographic macro depth of field while keeping every person's face sharp, visible and large enough to recognize. Integrate the subjects seamlessly with matching perspective, lighting, shadows and reflections.

For group photographs, include exactly one recognizable miniature human for every source person, together in one shared scene. Preserve their distinct identities, individual proportions and outfits. Do not omit, duplicate, merge or replace anyone.

Fit the composition naturally to the requested portrait or landscape canvas, keeping all subjects comfortably within the print margins. Avoid cartoon styling, plastic skin, dolls, figurines, action figures, oversized heads, distorted anatomy, floating bodies and visible compositing artifacts."""


def upgrade():
    templates = sa.table("ai_templates", sa.column("id"), sa.column("name"), sa.column("name_tr"),
                         sa.column("description"), sa.column("prompt"), sa.column("thumbnail"), sa.column("enabled"))
    op.bulk_insert(templates, [{
        "id": "coffee-adventure", "name": "Coffee Cup Adventure", "name_tr": "Kahve Fincanı Macerası",
        "description": "A photorealistic miniature adventure among giant coffee cups and cafe treats.",
        "prompt": PROMPT, "thumbnail": "coffee-adventure.svg", "enabled": True,
    }])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
