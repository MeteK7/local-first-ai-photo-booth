"""Versioned crowd-portrait instructions and native-detail output policy."""
THEME_ID = "one-in-a-million"
PROMPT_VERSION = "one-in-a-million-v1"
IMAGE_SIZE = "4K"
DETAIL_SIZES = {"3:2": (3840, 2560), "2:3": (2560, 3840)}
IDENTITY_INSTRUCTIONS = (
    "Edit the supplied photograph into a physical crowd installation. Preserve every subject's recognizable "
    "identity, facial structure, skin-tone colour grouping, age, expression, hairstyle, pose, clothing colours "
    "and relative position. Depict their likeness entirely through separate people, never literal skin or a "
    "photographic face underneath. Never imitate another real or famous person. Avoid celebrity references, "
    "logos and copyrighted characters. Keep every subject inside the print margins. Produce one "
    "photorealistic image of the installation. "
)
