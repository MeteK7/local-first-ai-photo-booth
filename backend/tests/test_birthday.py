from io import BytesIO
import pytest
from PIL import Image, ImageChops
from pydantic import ValidationError
from app.birthday import render, sample, size, TEMPLATES, WINDOWS
from app.multi_photo import BirthdayPlan
from app.sessions import PLAN_ADAPTER

@pytest.mark.parametrize("template", TEMPLATES)
def test_birthday_print_order_text_and_originals(template):
    colors=[(215,36,30),(32,161,80),(24,76,194),(227,176,36)]
    sources=[Image.new("RGB",(120,80),color) for color in colors]
    originals=[s.tobytes() for s in sources]
    try:
        plan=BirthdayPlan(template=template,name="İpek Şule Çığ Öztürk")
        assert PLAN_ADAPTER.validate_json(plan.model_dump_json()) == plan
        with Image.open(BytesIO(render(sources,plan))) as result:
            assert result.size == size(template)
            assert result.info["dpi"] == (300,300)
            aw,ah=(1536,1024) if template in ("neon","cheerful") else (1024,1536)
            for corners,color in zip(WINDOWS[template],colors):
                x=sum(p[0] for p in corners)/4; y=sum(p[1] for p in corners)/4
                actual=result.getpixel((round(x*result.width/aw),round(y*result.height/ah)))
                assert max(abs(a-b) for a,b in zip(actual,color)) < 8
        assert render(sources,plan) != render(sources,BirthdayPlan(template=template))
        assert [s.tobytes() for s in sources] == originals
        with Image.open(BytesIO(sample(plan))) as preview:
            assert preview.size == tuple(v*2//5 for v in size(template))
    finally:
        for source in sources: source.close()

def test_name_validation_and_fixed_four_shots():
    assert BirthdayPlan(template="neon",name="  İpek   Şule ").name == "İpek Şule"
    for kwargs in ({"name":"x"*33},{"name":"bad\x00"},{"count":3},{"template":"../secret"}):
        with pytest.raises(ValidationError): BirthdayPlan(**{"template":"neon",**kwargs})


def test_name_updates_are_locked_after_finalization(monkeypatch):
    from contextlib import nullcontext
    from types import SimpleNamespace
    from fastapi import HTTPException
    from app import photos
    session=SimpleNamespace(id="session",multi_photo_plan=None,capture_plan=lambda:BirthdayPlan(template="neon"))
    request=SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=SimpleNamespace(begin=lambda:nullcontext(None)))))
    monkeypatch.setattr(photos,"filmstrip_session",lambda *args,**kwargs:session)
    monkeypatch.setattr(photos,"saved_filmstrip",lambda *args:None)
    result=photos.birthday_name(photos.BirthdayName(name=" İpek "),request)
    assert result.name == "İpek" and session.multi_photo_plan["name"] == "İpek"
    monkeypatch.setattr(photos,"saved_filmstrip",lambda *args:object())
    with pytest.raises(HTTPException) as error:
        photos.birthday_name(photos.BirthdayName(name="Other"),request)
    assert error.value.status_code == 409
    assert session.multi_photo_plan["name"] == "İpek"


def test_catalog_has_all_six_and_rejects_invalid_template():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from types import SimpleNamespace
    from app.sessions import router
    app=FastAPI(); app.state.settings=SimpleNamespace(time_sculpture_enabled=False); app.include_router(router)
    with TestClient(app) as client:
        choices=client.get("/api/sessions/multi-photo-studio").json()["birthday"]
        assert [c["id"] for c in choices] == list(TEMPLATES)
        assert all(c["default_plan"]["count"] == 4 for c in choices)
        assert client.get("/api/sessions/multi-photo-studio/birthday/unknown/preview").status_code == 422
