from io import BytesIO
from uuid import UUID

import numpy as np
import pytest
from PIL import Image
from pydantic import SecretStr
from sqlalchemy import select
from fastapi.testclient import TestClient

from app import ai_worker,crowd_renderer,ai_photos
from app.ai_photos import AIJob,AIUsage,AITemplate
from app.crowd_geometry import Camera
from app.crowd_provider import VERSION
from test_ai_jobs import booth,body,drain,seed,URL
from test_foundation import BASE,HEADERS,settings


def test_photographic_material_masks_protect_heads_and_have_transparent_backgrounds():
    atlas=crowd_renderer.assets()
    assert len(atlas)==24
    for fixed,weight,alpha in atlas:
        h,w=alpha.shape
        assert np.any(alpha<.01) and np.any(alpha>.95)
        assert np.all(weight[:int(h*.23)]==0)
        assert np.any(fixed[:int(h*.23)]>0)
        assert np.all(weight>=0) and np.any(weight>0)


def test_camera_preserves_tilted_landmarks_without_a_face_height_field():
    camera=Camera(1696,2528,pixels_per_metre=13)
    pixels=np.array([[420,500],[720,460],[600,650],[530,810],[715,790]])
    centre=camera.unproject(pixels)
    np.testing.assert_allclose(camera.project(centre),pixels,atol=1e-9)
    feet=centre.copy();feet[:,2]=0
    assert np.all(feet[:,2]==0)


@pytest.fixture
def enabled_booth(booth):
    with booth.state.db.begin() as db:
        previous=db.get(AITemplate,'crowd-portrait').enabled
        db.get(AITemplate,'crowd-portrait').enabled=True
    try:yield booth
    finally:
        with booth.state.db.begin() as db:db.get(AITemplate,'crowd-portrait').enabled=previous


@pytest.mark.postgres
@pytest.mark.parametrize('ratio,size',[('2:3',(3392,5056)),('3:2',(5056,3392))])
def test_local_job_never_contacts_gemini_and_keeps_native_and_print_delivery(enabled_booth,monkeypatch,ratio,size):
    booth=enabled_booth
    cfg=booth.state.settings
    cfg.ai_provider='auto';cfg.gemini_api_key=SecretStr('offline-test-only');cfg.crowd_local_renderer=True
    def forbidden(*args,**kwargs):raise AssertionError('Local crowd must not contact or probe Gemini')
    monkeypatch.setattr(ai_photos,'configuration_available',forbidden)
    monkeypatch.setattr(ai_worker,'make_provider',forbidden)
    calls=[]
    def render(image,aspect_ratio):
        assert image.size==(3000,2000) and aspect_ratio==ratio
        calls.append(aspect_ratio)
        return Image.new('RGB',size,'#987654'),{}
    monkeypatch.setattr(crowd_renderer,'render_image',render)
    with TestClient(booth,base_url=BASE) as client:
        photo_id,source=seed(booth,client)
        request=body(photo_id,theme_id='crowd-portrait',consent_provider='gemini',output_format=ratio)
        response=client.post(URL,headers=HEADERS,json=request)
        assert response.status_code==202,response.text
        job_id=UUID(response.json()['id'])
        assert response.json()['provider']=='local-crowd'
        assert client.post(URL,headers=HEADERS,json=request).json()['id']==str(job_id)
        assert drain(booth)==job_id and calls==[ratio]
        assert client.get(f'{URL}/jobs/{job_id}').json()['state']=='completed'
        with Image.open(BytesIO(client.get(f'{URL}/{job_id}/download').content)) as result:
            assert result.size==size
        with booth.state.db() as db:
            job=db.get(AIJob,job_id)
            assert job.model==VERSION and job.prompt_version==VERSION and job.image_size=='4K'
            assert job.reference_sha256 is None and not job.sends_photo
            usage=db.scalars(select(AIUsage).where(AIUsage.job_id==job_id)).all()
            assert len(usage)==1 and usage[0].provider=='local-crowd' and usage[0].input_tokens==0
        from app.media import asset_path
        assert asset_path(cfg.data_root,'originals',photo_id).read_bytes()==source
        with Image.open(asset_path(cfg.data_root,'ai-print',job_id)) as result:
            assert result.size==((1200,1800) if ratio=='2:3' else (1800,1200))
