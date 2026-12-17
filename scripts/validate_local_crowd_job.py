"""Full local-render/queue/delivery check on fictional input; test DB, no network."""
from pathlib import Path
from datetime import UTC,datetime
from hashlib import sha256
from io import BytesIO
import json,sys,tempfile
from uuid import UUID,uuid4

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT/'backend'),str(ROOT/'backend/tests')]
import pytest
from PIL import Image
from pydantic import SecretStr
from fastapi.testclient import TestClient
from sqlalchemy import select
from app import ai_worker
from app.ai_photos import AIJob,AITemplate,AIUsage,JobState
from app.media import save_original,asset_path
from app.photos import OriginalPhoto
from app.sessions import BoothSession
from conftest import never_use_live_ai
from test_ai_jobs import booth as booth_fixture,body,URL
from test_foundation import settings as settings_fixture,BASE,HEADERS


def run():
    out=ROOT/'.tools/local-crowd-job-check'
    out.mkdir(exist_ok=True)
    with pytest.MonkeyPatch.context() as patch:
        never_use_live_ai.__wrapped__(patch)
        patch.setenv('PHOTOBOOTH_RUN_DB_TESTS','1')
        cfg=settings_fixture.__wrapped__(Path(tempfile.mkdtemp(dir=out)))
        app=booth_fixture.__wrapped__(cfg,patch)
        app.state.settings.ai_provider='auto'
        app.state.settings.gemini_api_key=SecretStr('offline-local-check-only')
        app.state.settings.crowd_local_renderer=True
        # A zero live-call allowance must still permit the local renderer.
        app.state.settings.developer_live_daily_cap=0
        source=(ROOT/'frontend/e2e/fixtures/fictional-customer.jpg').read_bytes()
        with app.state.db.begin() as db:
            old_enabled=db.get(AITemplate,'crowd-portrait').enabled
            db.get(AITemplate,'crowd-portrait').enabled=True
        try:
            with TestClient(app,base_url=BASE) as client:
                session_id=UUID(client.post('/api/sessions',headers=HEADERS).json()['id'])
                photo_id=uuid4();save_original(cfg.data_root,photo_id,source)
                with Image.open(BytesIO(source)) as image:width,height=image.size
                with app.state.db.begin() as db:
                    owner=db.get(BoothSession,session_id)
                    owner.is_test=True
                    owner.test_config={'mode':'live','delay':0,'outcome':'success','allow_live':False,'real_printing':False}
                    db.add(OriginalPhoto(id=photo_id,session_id=session_id,request_id=uuid4(),captured_at=datetime.now(UTC),
                                         byte_size=len(source),width=width,height=height))
                try:
                    request=body(photo_id,theme_id='crowd-portrait',consent_provider='gemini',output_format='2:3')
                    response=client.post(URL,headers=HEADERS,json=request)
                    assert response.status_code==202,response.text
                    job_id=UUID(response.json()['id'])
                    assert response.json()['provider']=='local-crowd'
                    assert client.post(URL,headers=HEADERS,json=request).json()['id']==str(job_id)
                    with app.state.db.begin() as db:
                        job=db.get(AIJob,job_id)
                        job.state,job.updated_at=JobState.PROCESSING,datetime.now(UTC)
                    import asyncio
                    asyncio.run(ai_worker.process(app.state.settings,app.state.db,job))
                    status=client.get(f'{URL}/jobs/{job_id}').json()
                    assert status['state']=='completed',status
                    content=client.get(f'{URL}/{job_id}/download').content
                    assert content==client.get(f'{URL}/{job_id}/preview').content
                    with Image.open(BytesIO(content)) as image:
                        assert image.size==(3392,5056) and not image.getexif()
                    with Image.open(asset_path(cfg.data_root,'ai-print',job_id)) as image:
                        assert image.size==(1200,1800) and image.info['dpi']==(300,300)
                    assert asset_path(cfg.data_root,'originals',photo_id).read_bytes()==source
                    with app.state.db() as db:
                        usage=db.scalars(select(AIUsage).where(AIUsage.job_id==job_id)).all()
                        assert len(usage)==1 and usage[0].provider=='local-crowd' and usage[0].input_tokens==0
                    (out/'master.jpg').write_bytes(content)
                    report={'job':str(job_id),'provider':'local-crowd','external_calls':0,'native':[3392,5056],
                            'print':[1200,1800],'source_sha256':sha256(source).hexdigest(),
                            'original_preserved':True,'idempotency':True,'test_database_only':True}
                    (out/'result.json').write_text(json.dumps(report,indent=2))
                    print(json.dumps(report,indent=2))
                finally:client.post('/api/sessions/current/finish',headers=HEADERS,json={'state':'completed'})
        finally:
            with app.state.db.begin() as db:db.get(AITemplate,'crowd-portrait').enabled=old_enabled


if __name__=='__main__':run()
