"""Identity wording for transformations whose material is part of the theme."""

from pathlib import Path

from app.limited_edition import THEME_ID as LIMITED_THEME, IDENTITY as LIMITED_IDENTITY

CROWD_THEME = "crowd-portrait"
CROWD_REFERENCE_SHA256 = "9fbf7f85a8c11c85bb1d95a142b0a1d5a53dd2626896364ae79464ba17278f26"
CROWD_PROMPT = (Path(__file__).parent / "assets/ai-prompts/crowd-portrait-20261217.prompt.txt").read_text(encoding="utf-8")

# Legacy wording retained for historical studies; new Crowd jobs use the complete catalog prompt.
REFERENCE_ROLES = (
    " Image 1 is the source photograph: preserve only its subjects' identities, expressions, clothing, poses "
    "and composition. Image 2 is solely a style reference for the aerial crowd, fine human figures and "
    "organic distribution. Do not copy Image 2's person's face, hair, pose or clothing. Make the individual "
    "people somewhat more visible than in Image 2 without reducing the accuracy of Image 1's subjects. "
    "Avoid uniform rows: vary individual orientations and spacing inside the facial regions as well as outside. "
)
CROWD_IDENTITY = (
    "Recreate every subject in the supplied photograph with recognizable identity, age, facial structure, "
    "skin-tone relationships, expression, hairstyle, clothing, accessories, pose and relative position. "
    "All apparent skin texture and facial detail must be formed entirely by individual clothed people, "
    "never actual skin, a photographic face underneath, or a painted surface. "
    "Never imitate any other real or famous person's likeness. Use an original fictional design, "
    "without celebrity references, logos or copyrighted characters. Keep all subjects unobstructed "
    "and comfortably inside the print margins. Produce one photorealistic image. "
)


def identity_for_theme(theme_id: str, default: str) -> str:
    return {CROWD_THEME: CROWD_IDENTITY, LIMITED_THEME: LIMITED_IDENTITY}.get(theme_id, default)


MATERIAL_THEMES = frozenset({CROWD_THEME, LIMITED_THEME})
NATIVE_DELIVERY_THEMES = frozenset({CROWD_THEME, LIMITED_THEME})
