"""Collectible identity and language-specific packaging instructions."""

from app.i18n import Locale, translate

THEME_ID = "limited-edition"
IDENTITY = (
    "Transform every person in the supplied photograph into a separate, recognizable manufactured "
    "miniature collectible action figure. Preserve each person's identity, age, facial structure, skin tone, "
    "expression, hairstyle, distinctive features, body proportions, clothing colours and visible personal "
    "accessories. Express facial detail as carefully sculpted, subtly painted molded material, not living "
    "skin, a flat photograph, a mannequin or a wax figure. Keep realistic proportions without caricature. "
    "Never replace a subject with another real or famous person's likeness. Use an original unbranded "
    "design without celebrity references, commercial logos or copyrighted characters. Keep every face "
    "unobstructed. Produce one photorealistic product photograph. "
)


def packaging_prompt(locale: Locale) -> str:
    language = "Turkish" if locale == "tr" else "English"
    title = translate("ai.limitedEdition.packaging.title", locale)
    label = translate("ai.limitedEdition.packaging.label", locale)
    letterforms = (
        " In SINIRLI, all three I letters are plain dotless uppercase I (U+0049); "
        "never place a dot above any of them. In ÜRETİM, preserve the umlaut on Ü "
        "and the dot above the Turkish capital İ (U+0130). Copy the supplied uppercase "
        "title without recasing or substituting letters. Check the title letter by letter "
        "before finalizing the image. "
    ) if locale == "tr" else ""
    return (
        f' All visible packaging text must be in {language}. Render the prominent title exactly "{title}" '
        f'and the exclusive collector badge exactly "{label}". Use crisp, attractive, legible typography '
        "with correct spelling and Turkish glyphs where applicable. Use only these two text elements; "
        "omit invented brand names, slogans, meaningless fine print and other lettering. "
        "The collector badge contains only its requested number text, without words above or below it. "
        "Do not add EXCLUSIVE, COLLECTOR, SERIES, EDITION or any other decorative badge wording. "
        "These exact two text elements override conventional retail-packaging slogans. "
        + letterforms
    )


def framing_prompt(aspect_ratio: str) -> str:
    shape = ("a wide, horizontally proportioned collector box, with accessories arranged beside the figures"
             if aspect_ratio == "3:2" else "a portrait-format collector package with a balanced vertical layout")
    return (
        f" Compose {shape}, matching the actual backing card proportions to the requested canvas. "
        "Use a straight-on frontal view with the backing card parallel to the image plane. "
        "The outer packaging frame must fill the canvas edge-to-edge: its straight top, bottom, left "
        "and right edges coincide with the image boundaries. Add no external margin, white border, "
        "studio-background band, floor or extra print padding around the package. "
        "Keep all four outer corners visible with their natural rounded radius; background may appear "
        "only in the small corner cutouts outside those rounded corners, never as a band along an edge. "
        "Fit the entire figure, feet, accessories, hanging slot, title and edition label inside the packaging "
        "with internal design spacing. Preserve the complete contents without stretching or cutting them off. "
    )
