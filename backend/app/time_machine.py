"""Year-specific photographic direction for the Time Machine theme."""

from datetime import UTC, datetime

MIN_YEAR = 1920
DEFAULT_YEAR = 1970

ERA_STYLES = {
    1920: "a black-and-white silver-gelatin studio photograph, soft tonal range and fine grain",
    1930: "a black-and-white portrait with sculpted studio lighting and subtle silver-gelatin grain",
    1940: "a black-and-white documentary photograph with natural contrast and visible film grain",
    1950: "a mid-century colour film portrait with warm skin tones, restrained saturation and soft grain",
    1960: "a colour slide photograph with rich but natural colours and fine film grain",
    1970: "a warm colour negative film photograph with earthy tones, gently faded shadows and organic grain",
    1980: "a colour film snapshot with direct flash, lively colours and subtle film grain",
    1990: "a candid 35mm consumer-film snapshot with on-camera flash, natural colours and mild grain",
    2000: "an early consumer digital-camera snapshot with direct flash and subtle digital texture",
    2010: "a natural, clean digital photograph with the everyday styling of the early smartphone era",
    2020: "a contemporary photographic portrait with natural lighting and realistic digital detail",
}


def year_selection() -> dict[str, int]:
    return {"min": MIN_YEAR, "max": datetime.now(UTC).year, "default": DEFAULT_YEAR}


def year_prompt(year: int) -> str:
    style = ERA_STYLES.get(year // 10 * 10, ERA_STYLES[2020])
    return (
        f" Reimagine the supplied photo as an authentic photograph taken in the year {year}. "
        "Transform the entire scene, including the foreground and background. "
        f"Rebuild the environment for {year}: architecture, interiors, furniture, street details, "
        "vehicles, technology, signage and everyday objects must all be period-appropriate where visible. "
        "Replace modern elements throughout the scene, rather than leaving the present-day background intact. "
        f"If the original setting cannot be convincingly adapted, use a plausible setting from {year} "
        "in the same cultural context. Match perspective, lighting and shadows between the person and environment. "
        f"Use {style}. Match clothing, hairstyle, surroundings, props and photographic technique "
        f"to {year}, respecting the subject's cultural context. Remove anachronistic modern objects. "
        "Preserve the subject's identity, skin tone, apparent age and expression; this is a change "
        "of era, not an ageing effect. Keep the face clearly recognisable. Avoid caricature, "
        "costume-party styling, text, dates, watermarks, artificial borders and excessive damage."
    )
