"""Add the independent Internet Cafe 2005 catalog entry."""

from alembic import op
import sqlalchemy as sa

revision = "20261214_29"
down_revision = "20261213_28"
branch_labels = None
depends_on = None

PROMPT = """Create one photorealistic candid photograph of every person in the source photograph inside an ordinary, naturally occupied Turkish internet cafe or computer lab around 2005. Evoke everyday early internet culture from approximately 2000 to 2010, with a coherent setting centered on 2005. The photograph must feel as if it was actually taken then, not a modern nostalgic recreation, museum exhibit, themed exhibition, promotional set or technology showroom.

Preserve every source person's recognizable identity, age, facial features, skin tone, hairstyle and expression. Include each source person exactly once, with distinct natural human proportions, sharp unobstructed faces and believable interaction with the room. Adapt clothing and visible accessories to casual styles of the period; replace modern wearable technology and other anachronistic source objects. For cropped source photographs, complete missing body areas conservatively. Keep groups together in one shared scene without omitting, duplicating or merging anyone.

Replace the original surroundings completely with a modest, lived-in cafe: bulky curved-glass 4:3 CRT monitors, beige or early black-and-silver desktop towers, wired keyboards and mice, simple wired headphones or small desktop speakers, visible practical cabling, worn laminate computer desks and ordinary office chairs. Use plausible everyday wear, close-set workstations, fluorescent ceiling lights and unpretentious period decoration. Optional details such as numbered stations, a wall clock, CD cases or a small Turkish tea glass should feel incidental, not arranged as a nostalgia checklist. Every visible device, furnishing, accessory and decorative element must belong to the represented period.

Make the computers feel independently used. Across visible monitors, vary screen content, window arrangements, colors and activity: an MSN Messenger-era contact list or chat window, an early web browser or forum, a period first-person shooter or strategy-game scene, a simple desktop, and an idle or dark screen are possible alternatives. Choose a natural subset according to the number of visible screens; do not force all examples into every image. Never clone the same application, game view, desktop layout or Windows XP wallpaper across the monitors. Windows XP imagery must not dominate the room. Keep interfaces small, incidental and consistent with early-2000s software, without prominent logos, copyrighted characters or advertising. Avoid the appearance of a Microsoft advertisement or a bank of coordinated demonstration screens.

Seat or position the subjects naturally at or beside the workstations, with plausible hands, chairs, keyboard placement and screen sightlines. A few unobtrusive background patrons may make the cafe feel in use, but must not duplicate, replace or obscure the source people. Vary the desk arrangement, screen activities, viewpoint and casual framing across generations while keeping one consistent room, perspective and scale. Match the subjects' lighting, contact shadows and CRT reflections to the environment.

Use the visual character of an ordinary early-2000s consumer compact-camera snapshot: modest dynamic range, slight sensor noise and gentle softness in the surroundings, fluorescent room light mixed with CRT glow and restrained direct on-camera flash. Keep all source faces clear and recognizable and retain enough detail for a good print. Avoid cinematic color grading, modern HDR, glossy studio lighting, extreme bokeh, heavy artificial aging, sepia, illustration and visible compositing artifacts. Fill the requested portrait or landscape canvas naturally, keeping every subject comfortably within the print margins.

Exclude modern smartphones, smartwatches, tablets, laptops with contemporary designs, flat-panel or ultrawide monitors, bezel-free displays, RGB gaming equipment, LED light strips, modern gaming chairs, wireless earbuds, contemporary consoles, present-day app interfaces and other post-period objects. Do not add a decorative frame, caption, watermark or oversized date stamp."""


def upgrade():
    templates = sa.table("ai_templates", sa.column("id"), sa.column("name"), sa.column("name_tr"),
                         sa.column("description"), sa.column("prompt"), sa.column("thumbnail"), sa.column("enabled"))
    op.bulk_insert(templates, [{
        "id": "internet-cafe-2005", "name": "Internet Café 2005", "name_tr": "İnternet Kafe 2005",
        "description": "An authentic early-2000s internet cafe snapshot with CRT computers and everyday internet culture.",
        "prompt": PROMPT, "thumbnail": "internet-cafe-2005.svg", "enabled": True,
    }])


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
