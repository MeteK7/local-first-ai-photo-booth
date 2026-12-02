from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.ai_photos import GenerateRequest
from app.time_machine import year_prompt, year_selection


def request(**values):
    return GenerateRequest(asset_id=uuid4(), request_id=uuid4(), consent_provider="mock",
                           theme_id=values.pop("theme_id", "time-machine"), **values)


@pytest.mark.parametrize("year", [1920, 1950, 1970, 1980, 1990, 2000, 2010, 2020, 1987])
def test_time_machine_accepts_exact_years_and_preserves_identity(year):
    assert request(year=year).year == year
    prompt = year_prompt(year)
    assert f"year {year}" in prompt
    assert "identity, skin tone, apparent age and expression" in prompt
    assert "Transform the entire scene, including the foreground and background." in prompt
    assert f"Rebuild the environment for {year}" in prompt


@pytest.mark.parametrize("values", [
    {}, {"year": None}, {"year": 1919}, {"year": 2100}, {"year": 1980.5},
    {"year": "1980"}, {"year": True}, {"year": 1980, "theme_id": "astronaut"},
])
def test_year_validation_rejects_missing_unsupported_and_unrelated_values(values):
    with pytest.raises(ValidationError):
        request(**values)


def test_current_year_and_existing_themes_are_supported():
    assert request(year=year_selection()["max"]).year == year_selection()["max"]
    assert request(theme_id="astronaut").year is None
    assert "black-and-white" in year_prompt(1925)
    assert "colour film" in year_prompt(1955)
    assert "earthy tones" in year_prompt(1975)
    assert "digital-camera" in year_prompt(2005)
    assert year_prompt(1925) != year_prompt(2005)
