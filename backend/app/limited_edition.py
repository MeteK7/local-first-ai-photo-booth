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
    return (
        f' All visible packaging text must be in {language}. Render the prominent title exactly "{title}" '
        f'and the exclusive collector badge exactly "{label}". Use crisp, attractive, legible typography '
        "with correct spelling and Turkish glyphs where applicable. Use only these two text elements; "
        "omit invented brand names, slogans, meaningless fine print and other lettering. "
        "The collector badge contains only its requested number text, without words above or below it. "
        "Do not add EXCLUSIVE, COLLECTOR, SERIES, EDITION or any other decorative badge wording. "
        "These exact two text elements override conventional retail-packaging slogans. "
    )


def framing_prompt(aspect_ratio: str) -> str:
    shape = ("a wide, horizontally proportioned collector box, with accessories arranged beside the figures"
             if aspect_ratio == "3:2" else "a portrait-format collector package with a balanced vertical layout")
    return (
        f" Compose {shape}. Photograph the complete package from sufficient distance: "
        "the cardboard, transparent cover, top hanging tab and all four outer corners must be visible. "
        "Leave an uninterrupted studio-background margin around every side, with the package occupying "
        "no more than about 80 percent of either canvas dimension. Do not zoom in or crop the top edge "
        "to enlarge the figure. Adapt the actual package proportions to the canvas instead. "
    )
