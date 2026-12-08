from io import BytesIO
from types import SimpleNamespace
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError
from app.mixed_multi import WINDOWS, PRINT_SIZE, PREVIEW_SIZE, ARTWORK, render_mixed, mixed_preview
from app.multi_photo import MixedPlan, capture_directions, print_layout, StripLayout
from app.sessions import PLAN_ADAPTER, router


def test_mixed_plan_roundtrip_and_validation():
    plan=MixedPlan()
    assert PLAN_ADAPTER.validate_json(plan.model_dump_json()) == plan
    assert print_layout(plan) == StripLayout.GRID
    assert capture_directions(plan).title_key == "studio.experience.mixed.name"
    for value in ({"count":3},{"template":"../secret"},{"version":2},{"name":"Unrequested"}):
        with pytest.raises(ValidationError): MixedPlan(**value)


def test_comic_fills_four_panels_and_preserves_foreground_and_originals(tmp_path):
    colors=[(215,36,30),(32,161,80),(24,76,194),(227,176,36)]
    paths=[]
    for index,color in enumerate(colors):
        path=tmp_path/f"{index}.jpg"
        with Image.new("RGB",(180,120),color) as photo: photo.save(path)
        paths.append(path)
    originals=[p.read_bytes() for p in paths]
    with Image.open(ARTWORK/"mixed-comic-heroes.png") as art, Image.open(BytesIO(render_mixed(paths))) as output:
        assert output.size == PRINT_SIZE
        assert output.info["dpi"] == (300,300)
        for corners,color in zip(WINDOWS,colors):
            x,y=(sum(p[axis] for p in corners)/4 for axis in (0,1))
            point=(round(x*output.width/art.width),round(y*output.height/art.height))
            assert max(abs(a-b) for a,b in zip(output.getpixel(point),color)) < 5
        with art.convert("RGB") as rgb, rgb.resize(PRINT_SIZE,Image.Resampling.LANCZOS) as reference:
            for x,y in [(30,30),(520,170),(205,1350),(650,1450)]:
                point=(round(x*output.width/art.width),round(y*output.height/art.height))
                assert max(abs(a-b) for a,b in zip(output.getpixel(point),reference.getpixel(point))) < 20
    assert originals == [p.read_bytes() for p in paths]
    with Image.open(BytesIO(mixed_preview())) as image: assert image.size == PREVIEW_SIZE
    with pytest.raises(ValueError): render_mixed(paths[:3])


def test_mixed_catalog_and_preview():
    app=FastAPI(); app.state.settings=SimpleNamespace(time_sculpture_enabled=False); app.include_router(router)
    with TestClient(app) as client:
        choices=client.get("/api/sessions/multi-photo-studio").json()["mixed"]
        assert len(choices)==1 and choices[0]["default_plan"]==MixedPlan().model_dump()
        response=client.get(choices[0]["preview"])
        assert response.status_code==200 and response.headers["content-type"]=="image/jpeg"
        assert client.get("/api/sessions/multi-photo-studio/mixed/unknown/preview").status_code==404
