"""Add Limited Edition and snapshot the generation language."""

from alembic import op
import sqlalchemy as sa

revision = "20261212_23"
down_revision = "20261212_22"
branch_labels = None
depends_on = None

PROMPT = """Create a premium commercial studio product photograph of a personalized, physically manufactured collectible action figure inside original retail blister packaging. The customer must immediately recognize themselves in the sculpted miniature. This is a three-dimensional toy with convincing volume, finely molded and subtly painted surfaces, detailed miniature clothing and discreet articulation at appropriate shoulders, elbows, hips and knees. Preserve the source person's recognizable face, expression, hairstyle, skin tone, body proportions, clothing colours, textures and visible personal accessories. Avoid caricature, exaggerated heads, waxy skin or generic toy faces.

Show each figure completely from head to feet, comfortably inside its dedicated molded compartment. For a cropped source photograph, complete only the missing lower body conservatively with clothing and footwear consistent with the visible outfit. Keep natural proportions and adapt the pose only as needed for clear full-body presentation. Do not flatten the source photograph onto a backing card or depict a real full-sized person standing in a box.

Design premium cardboard backing and a clear molded plastic cover, with convincing thickness, formed edges, sealed rims, a restrained hanging tab and subtle cardboard texture. Use elegant typography, balanced graphic spacing and a coordinated palette that complements the subjects' clothing. Vary the original packaging design tastefully with each photograph while maintaining a refined, exclusive collectible identity. Do not imitate an existing toy brand or add commercial logos.

Include approximately three to five miniature accessories in total for the whole set, each in its own separate, realistically molded compartment. Prioritize appropriate objects actually visible in the source photograph, while preserving accessories the figures are wearing. Do not infer profession, personality, interests or hobbies from physical appearance. Where there is insufficient source evidence, use neutral collector display accessories such as a miniature display base, a clear support stand and a small protective carrying case; do not invent a biographical theme. Match accessory scale, materials and colours to the figures and keep them clearly separated from the bodies.

For multiple people, include exactly one separate, recognizable figure for every source person in one larger special-edition collector set. Preserve each person's distinct face, hair, skin tone, clothing and relative arrangement. Give every figure its own roomy compartment and keep all faces visible. Do not omit, duplicate, merge or replace anyone. Adapt the backing, accessory arrangement and overall package proportions to the number of subjects and the requested portrait or landscape canvas.

Photograph the entire package from a frontal or gentle three-quarter viewpoint against a clean, unobtrusive studio background. Keep the complete package, all figures, every accessory and the title comfortably within the image boundaries and print margins. Use professional soft studio lighting, natural contact shadows and realistic controlled reflections that reveal the transparent plastic without obscuring faces or lettering. Render convincing physical depth, crisp sculpted facial detail and premium miniature materials. Avoid flat illustration, cheap packaging, distorted anatomy, extra limbs, missing features, heavy plastic glare or excessive text."""


def upgrade():
    op.add_column("ai_jobs", sa.Column("locale", sa.String(2), nullable=False, server_default="en"))
    templates = sa.table("ai_templates", sa.column("id"), sa.column("name"), sa.column("name_tr"),
                         sa.column("description"), sa.column("prompt"), sa.column("thumbnail"), sa.column("enabled"))
    op.bulk_insert(templates, [{
        "id": "limited-edition", "name": "Limited Edition", "name_tr": "Sınırlı Üretim",
        "description": "A personalized premium collectible figure in original retail packaging.",
        "prompt": PROMPT, "thumbnail": "limited-edition.svg", "enabled": True,
    }])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
