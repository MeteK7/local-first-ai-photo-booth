import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from io import BytesIO
from ipaddress import IPv4Interface
from secrets import token_urlsafe
from types import SimpleNamespace
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select

from app import ai_photos, ai_providers, ai_worker, creative, main, printing
from app.admin import AdminUser
from app.ai_photos import (AIJob, AITemplate, AIUsage, CONSENT_VERSION, DeveloperLiveQuotaReset,
                           day_count, live_test_count, usage_day)
from app.ai_providers import GeneratedImage, IDENTITY_INSTRUCTIONS, upload_copy
from app.developer_providers import ReplayStore
from app.downloads import create_delivery_app
from app.media import asset_path, save_jpeg
from app.photos import OriginalPhoto
from app.security import hash_password
from app.sessions import BoothSession, State
from test_foundation import BASE, HEADERS, settings

pytestmark = pytest.mark.postgres
PHOTOS = "/api/sessions/current/photos"
SOURCES = "/api/sessions/current/developer/photos"
ADMIN = "/api/admin/developer"


@asynccontextmanager
async def idle(*args):
    yield


@pytest.fixture
def developer_booth(settings, monkeypatch):
    cfg = settings.model_copy(update={"developer_simulate_delay_seconds": 0,
        "developer_ai_mode": "simulate", "developer_simulate_outcome": "success", "developer_replay_allow_live": False,
        "ai_provider": "gemini", "gemini_api_key": ai_providers.Settings(gemini_api_key='not-a-real-key').gemini_api_key,
        "ai_max_generations_per_session": 0, "ai_max_generations_per_day": 0})
    monkeypatch.setattr(main, "ai_worker", idle)
    monkeypatch.setattr(main, "creative_worker", idle)
    monkeypatch.setattr(main, "print_worker", idle)
    unexpected = []
    async def forbidden(*args, **kwargs):
        unexpected.append("external provider"); raise AssertionError("Unexpected live provider")
    monkeypatch.setattr(ai_providers.GeminiProvider, "generate", forbidden)
    monkeypatch.setattr(printing, "windows_job", lambda *args: pytest.fail("Unexpected physical printing"))
    app = main.create_app(cfg)
    name, password = f"developer-{uuid4()}", token_urlsafe(24)
    with app.state.db.begin() as db:
        # The guarded test database retains rows between independent test cases.
        for row in db.scalars(select(BoothSession).where(BoothSession.state == State.ACTIVE)):
            row.finish(State.CANCELED, datetime.now(UTC))
        db.add(AdminUser(username=name, password_hash=hash_password(password)))
    with TestClient(app, base_url=BASE) as client:
        assert client.post('/api/admin/login', json={"username": name, "password": password}, headers=HEADERS).status_code == 200
        yield app, client
    assert not unexpected


def enable(app, client, mode="simulate", outcome="success"):
    app.state.settings.developer_ai_mode = mode
    app.state.settings.developer_simulate_outcome = outcome
    response = client.put(ADMIN, json={"enabled": True}, headers=HEADERS)
    assert response.status_code == 200, response.text
    assert client.post('/api/sessions', headers=HEADERS).json()["is_test"] is True


def sample(client, name="portrait"):
    response = client.post(SOURCES, json={"request_id": str(uuid4()), "source": "sample", "sample": name}, headers=HEADERS)
    assert response.status_code == 201, response.text
    return response.json()


def queue(client, photo, theme="scientist", provider="mock"):
    return client.post(PHOTOS + '/ai', json={"asset_id": photo["id"], "theme_id": theme, "request_id": str(uuid4()),
        "consent": True, "consent_version": CONSENT_VERSION, "consent_provider": provider}, headers=HEADERS)


def drain(app):
    job = ai_worker.claim(app.state.db); assert job is not None
    asyncio.run(ai_worker.process(app.state.settings, app.state.db, job))
    return job.id


def test_off_authentication_and_switch_lock(developer_booth):
    app, client = developer_booth
    assert client.get('/api/developer/status').json()["enabled"] is False
    stranger = TestClient(app, base_url=BASE)
    assert stranger.put(ADMIN, json={"enabled": True}, headers=HEADERS).status_code == 401
    assert stranger.get(ADMIN).status_code == 401
    assert stranger.delete(ADMIN + '/replay', headers=HEADERS).status_code == 401
    assert stranger.post(ADMIN + '/live-quota/reset', headers=HEADERS).status_code == 401
    assert client.post(ADMIN + '/live-quota/reset').status_code == 403
    assert client.post('/api/sessions', headers=HEADERS).json()["is_test"] is False
    assert client.get(SOURCES).status_code == 404
    assert client.put(ADMIN, json={"enabled": True}, headers=HEADERS).status_code == 409
    assert client.get('/api/developer/status').json()["enabled"] is False
    stranger.close()


@pytest.mark.parametrize('name', ['portrait', 'landscape', 'group'])
def test_bundled_and_local_sample_sources_use_saved_originals(developer_booth, name):
    app, client = developer_booth; enable(app, client)
    catalog = client.get(SOURCES).json()
    assert {item['id'] for item in catalog['samples']} >= {'portrait', 'landscape', 'group'}
    photo = sample(client, name)
    assert photo['source'] == 'sample'
    assert client.get(PHOTOS + '/latest').json()['id'] == photo['id']
    assert client.get(f"{PHOTOS}/{photo['id']}/preview").status_code == 200
    if name == 'portrait': assert photo['height'] > photo['width']
    if name == 'landscape': assert photo['width'] > photo['height']
    folder = app.state.settings.data_root / 'developer-samples'; folder.mkdir()
    with Image.new('RGB', (720, 480), 'blue') as image: image.save(folder / 'my-example.png')
    assert any(item['id'] == 'local:my-example.png' for item in client.get(SOURCES).json()['samples'])
    assert sample(client, 'local:my-example.png')['width'] == 720
    assert client.post(SOURCES, json={"request_id": str(uuid4()), "source": "sample", "sample": "../private.jpg"}, headers=HEADERS).status_code == 404


def test_import_previous_capture_idempotency_and_retention(developer_booth):
    app, client = developer_booth; enable(app, client)
    original = sample(client)
    before = asset_path(app.state.settings.data_root, 'originals', UUID(original['id'])).read_bytes()
    originals = set((app.state.settings.data_root / 'originals').iterdir())
    request = {"request_id": str(uuid4()), "source": "previous", "photo_id": original['id']}
    first = client.post(SOURCES, json=request, headers=HEADERS).json()
    assert first['source'] == 'previous' and first['id'] != original['id']
    assert client.post(SOURCES, json=request, headers=HEADERS).json()['id'] == first['id']
    second = client.post(SOURCES, json={**request, 'request_id': str(uuid4())}, headers=HEADERS).json()
    assert second['id'] != first['id']
    assert set((app.state.settings.data_root / 'originals').iterdir()) == originals
    assert client.get(f"{PHOTOS}/{first['id']}/download").content == before
    assert client.get(f"{PHOTOS}/{second['id']}/preview").content == before
    with app.state.db() as db:
        for photo in (first, second):
            assert db.get(OriginalPhoto, UUID(photo['id'])).storage_id == UUID(original['id'])
    previous = {photo['id'] for photo in client.get(SOURCES).json()['previous']}
    assert original['id'] in previous and not {first['id'], second['id']} & previous
    imported = client.post('/api/sessions/current/developer/import', params={"request_id": str(uuid4())},
        content=before, headers={**HEADERS, 'Content-Type': 'image/jpeg'})
    assert imported.status_code == 201 and imported.json()['source'] == 'imported'
    assert asset_path(app.state.settings.data_root, 'originals', UUID(imported.json()['id'])).read_bytes() == before
    assert client.post('/api/sessions/current/developer/import', params={"request_id": str(uuid4())}, content=b'not an image', headers=HEADERS).status_code == 422
    assert client.post(PHOTOS, json={"request_id": str(uuid4())}, headers=HEADERS).json()['messages'][0]['key'] == 'developer.cameraDisconnected'
    with app.state.db.begin() as db:
        db.get(OriginalPhoto, UUID(original['id'])).captured_at = datetime.now(UTC) - timedelta(hours=25)
    request['request_id'] = str(uuid4())
    assert client.post(SOURCES, json=request, headers=HEADERS).status_code == 404
    assert asset_path(app.state.settings.data_root, 'originals', UUID(original['id'])).read_bytes() == before
    assert client.get(f"{PHOTOS}/{first['id']}/preview").content == before
    assert not {first['id'], second['id']} & {photo['id'] for photo in client.get(SOURCES).json()['previous']}


def test_previous_capture_shares_storage_across_sessions_and_all_delivery_paths(developer_booth, monkeypatch):
    app, client = developer_booth; enable(app, client)
    original = sample(client)
    original_id = UUID(original['id'])
    source_path = asset_path(app.state.settings.data_root, 'originals', original_id)
    source = source_path.read_bytes()
    with app.state.db() as db:
        saved = db.get(OriginalPhoto, original_id)
        source_metadata = (saved.session_id, saved.captured_at, saved.request_id, saved.source)
    assert client.post('/api/sessions/current/finish', json={'state': 'completed'}, headers=HEADERS).status_code == 200
    new_session = client.post('/api/sessions', headers=HEADERS).json()
    assert new_session['is_test']
    response = client.post(SOURCES, json={'request_id': str(uuid4()), 'source': 'previous',
                                         'photo_id': original['id']}, headers=HEADERS)
    assert response.status_code == 201, response.text
    photo = response.json()
    with app.state.db() as db:
        reused = db.get(OriginalPhoto, UUID(photo['id']))
        assert reused.session_id == UUID(new_session['id']) and reused.storage_id == original_id
        saved = db.get(OriginalPhoto, original_id)
        assert (saved.session_id, saved.captured_at, saved.request_id, saved.source) == source_metadata
    assert list((app.state.settings.data_root / 'originals').iterdir()) == [source_path]
    assert client.get(f"{PHOTOS}/{original['id']}/preview").status_code == 404
    assert client.get(f"{PHOTOS}/{photo['id']}/preview").content == source
    assert client.get(f"{PHOTOS}/{photo['id']}/download").content == source
    assert client.get(PHOTOS + '/latest').json()['id'] == photo['id']

    # Classic and AI jobs must keep the test-session ID while reading the shared JPEG.
    rendered = client.post(PHOTOS + '/creative', json={'asset_id': photo['id'], 'treatment': 'classic-filter'}, headers=HEADERS)
    assert rendered.status_code == 202, rendered.text
    assert creative.run_render(app.state.settings, app.state.db)
    assert client.get(PHOTOS + '/creative/' + rendered.json()['id'] + '/download').status_code == 200
    uploads = []
    upload = ai_worker.upload_copy
    def record_upload(content, *args):
        uploads.append(content)
        return upload(content, *args)
    monkeypatch.setattr(ai_worker, 'upload_copy', record_upload)
    assert queue(client, photo).status_code == 202
    job_id = drain(app)
    assert client.get(f'{PHOTOS}/ai/jobs/{job_id}').json()['state'] == 'completed'
    assert uploads == [source]

    printed = client.post(PHOTOS + '/print-jobs', json={'asset_id': photo['id'], 'kind': 'original'}, headers=HEADERS)
    assert printed.status_code == 202, printed.text
    printing.process_print_queue(app.state.settings, app.state.db, app.state.developer)
    assert asset_path(app.state.settings.data_root, 'test-prints', UUID(printed.json()['id'])).read_bytes() == source

    interface = IPv4Interface('192.168.42.7/24')
    app.state.download_base = f'http://{interface.ip}:8001'
    linked = client.post(PHOTOS + '/phone-links', json={'asset_id': photo['id'], 'kind': 'original'}, headers=HEADERS)
    assert linked.status_code == 201, linked.text
    delivery = create_delivery_app(app.state.settings.model_copy(update={'download_bind': interface}), app.state.db)
    with TestClient(delivery, base_url=app.state.download_base, client=('192.168.42.50', 55000)) as phone:
        link_path = urlsplit(linked.json()['url']).path
        assert phone.get(link_path).content == source
        assert client.post('/api/sessions/current/finish', json={'state': 'canceled'}, headers=HEADERS).status_code == 200
        assert phone.get(link_path).status_code == 404
    assert source_path.read_bytes() == source
    assert list((app.state.settings.data_root / 'originals').iterdir()) == [source_path]


def test_previous_capture_missing_source_is_not_copied_or_replaced(developer_booth):
    app, client = developer_booth; enable(app, client)
    original = sample(client)
    photo = client.post(SOURCES, json={'request_id': str(uuid4()), 'source': 'previous',
                                     'photo_id': original['id']}, headers=HEADERS).json()
    asset_path(app.state.settings.data_root, 'originals', UUID(original['id'])).unlink()
    assert client.get(f"{PHOTOS}/{photo['id']}/preview").status_code == 404
    assert client.get(SOURCES).json()['previous'] == []
    request = {'request_id': str(uuid4()), 'source': 'previous', 'photo_id': original['id']}
    assert client.post(SOURCES, json=request, headers=HEADERS).status_code == 404
    assert list((app.state.settings.data_root / 'originals').iterdir()) == []


def test_camera_source_keeps_the_normal_capture_pipeline(developer_booth, monkeypatch):
    app, client = developer_booth; enable(app, client)
    source = sample(client)
    jpeg = asset_path(app.state.settings.data_root, 'originals', UUID(source['id'])).read_bytes()
    monkeypatch.setattr(app.state.camera, 'status', lambda: SimpleNamespace(state='ready'))
    monkeypatch.setattr(app.state.camera, 'capture', lambda _: jpeg)
    request = {'request_id': str(uuid4())}
    captured = client.post(PHOTOS, json=request, headers=HEADERS)
    assert captured.status_code == 201 and captured.json()['source'] == 'camera'
    assert client.post(PHOTOS, json=request, headers=HEADERS).json()['id'] == captured.json()['id']
    assert client.get(PHOTOS + '/latest').json()['id'] == captured.json()['id']


@pytest.mark.parametrize(('outcome', 'expected'), [('success', 'completed'), ('failure', 'failed'), ('refusal', 'refused'), ('timeout', 'timeout')])
def test_simulation_uses_real_queue_outcomes_and_excludes_customer_caps(developer_booth, outcome, expected):
    app, client = developer_booth; enable(app, client, outcome=outcome)
    with app.state.db() as db:
        customer_usage = day_count(db, app.state.settings, datetime.now(UTC))
    photo = sample(client)
    response = queue(client, photo); assert response.status_code == 202, response.text
    job_id = UUID(response.json()['id'])
    if outcome == 'timeout':
        with app.state.db.begin() as db: db.get(AIJob, job_id).deadline_at = datetime.now(UTC) + timedelta(seconds=1)
    assert drain(app) == job_id
    result = client.get(f'{PHOTOS}/ai/jobs/{job_id}').json()
    assert result['messages'][0]['key'] == 'ai.status.' + expected
    with app.state.db() as db:
        assert db.get(AIJob, job_id).is_test
        assert db.scalar(select(AIUsage).where(AIUsage.job_id == job_id)).is_test
        assert day_count(db, app.state.settings, datetime.now(UTC)) == customer_usage
        assert db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.job_id == job_id, AIUsage.is_test.is_(False))) == 0
    catalog = client.get(PHOTOS + '/ai', params={'asset_id': photo['id']}).json()
    assert catalog['test_unlimited'] and catalog['enabled']
    assert queue(client, photo).status_code == 202


def test_expiry_defers_and_restart_always_returns_to_customer_mode(developer_booth):
    app, client = developer_booth
    app.state.settings.developer_timeout_minutes = 1
    enable(app, client)
    runtime = app.state.developer
    later = runtime.clock() + timedelta(minutes=2); runtime.clock = lambda: later
    assert client.get('/api/developer/status').json()['pending_off']
    assert client.get('/api/developer/status').json()['enabled']
    assert client.put(ADMIN, json={'enabled': False}, headers=HEADERS).status_code == 409
    assert client.put(ADMIN, json={'enabled': True, 'real_printing': True}, headers=HEADERS).status_code == 409
    assert client.post('/api/sessions/current/finish', json={'state': 'completed'}, headers=HEADERS).status_code == 200
    assert client.get('/api/developer/status').json()['enabled'] is False
    runtime.clock = lambda: datetime.now(UTC)
    enable(app, client)
    token = client.cookies.get('booth_customer')
    restarted = main.create_app(app.state.settings)
    with TestClient(restarted, base_url=BASE) as after:
        assert after.get('/api/developer/status').json()['enabled'] is False
        after.cookies.set('booth_customer', token, path='/api/sessions')
        assert after.get('/api/sessions/current').json() is None
        assert after.post('/api/sessions', headers=HEADERS).json()['is_test'] is False
    log = (app.state.settings.data_root / 'developer-mode.log').read_text()
    assert 'mode=true reason=operator' in log and 'mode=false reason=timeout' in log and 'reason=startup' in log


def test_printing_defaults_to_file_without_a_camera_or_printer(developer_booth):
    app, client = developer_booth; enable(app, client)
    photo = sample(client)
    request = client.post(PHOTOS + '/print-jobs', json={'asset_id': photo['id'], 'kind': 'original'}, headers=HEADERS)
    assert request.status_code == 202, request.text
    printing.process_print_queue(app.state.settings, app.state.db, app.state.developer)
    with app.state.db() as db:
        job = db.get(printing.PrintJob, UUID(request.json()['id']))
        assert job.is_test and job.state == 'sent'
    assert asset_path(app.state.settings.data_root, 'test-prints', job.id).read_bytes() == asset_path(app.state.settings.data_root, 'originals', UUID(photo['id'])).read_bytes()


def test_replay_explicit_save_hit_miss_matching_and_clear(developer_booth):
    app, client = developer_booth; enable(app, client, mode='replay')
    original = sample(client)
    source = asset_path(app.state.settings.data_root, 'originals', UUID(original['id'])).read_bytes()
    photo = client.post(SOURCES, json={'request_id': str(uuid4()), 'source': 'previous',
                                     'photo_id': original['id']}, headers=HEADERS).json()
    assert not asset_path(app.state.settings.data_root, 'originals', UUID(photo['id'])).exists()
    now = datetime.now(UTC)
    with app.state.db.begin() as db:
        theme = db.get(AITemplate, 'scientist')
        real = AIJob(id=uuid4(), original_id=UUID(photo['id']), template_id=theme.id, prompt=IDENTITY_INSTRUCTIONS + theme.prompt,
            provider='gemini', sends_photo=True, consented_at=now, consent_version=CONSENT_VERSION,
            state='completed', detail='', updated_at=now, created_at=now, deadline_at=now + timedelta(seconds=120),
            width=1800, height=1200, byte_size=100, model=app.state.settings.ai_model, aspect_ratio='2:3', image_size='2K',
            prompt_version='1', is_test=True)
        db.add(real)
    image = BytesIO()
    with Image.new('RGB', (1200, 1800), 'purple') as canvas: canvas.save(image, 'JPEG')
    save_jpeg(app.state.settings.data_root, 'ai-generated', real.id, image.getvalue())
    store = ReplayStore(app.state.settings); assert store.entries() == []
    assert client.post(f'{ADMIN}/replay/{real.id}', headers=HEADERS).status_code == 200
    assert len(store.entries()) == 1
    assert queue(client, photo).status_code == 202
    hit = drain(app)
    assert client.get(f'{PHOTOS}/ai/jobs/{hit}').json()['state'] == 'completed'
    assert queue(client, photo, theme='astronaut').status_code == 202
    miss = drain(app)
    assert client.get(f'{PHOTOS}/ai/jobs/{miss}').json()['messages'][0]['key'] == 'ai.status.replayMiss'
    args = [upload_copy(source), 'scientist', real.model, real.prompt, '1', '2:3', '2K']
    key, _ = store.identity(*args)
    assert store.read(key) is not None
    for index, value in [(0, b'other photo'), (1, 'astronaut'), (2, 'other-model'), (3, 'new prompt'), (4, '2')]:
        changed = args.copy(); changed[index] = value
        assert store.read(store.identity(*changed)[0]) is None
    assert client.delete(ADMIN + '/replay', headers=HEADERS).status_code == 409
    client.post('/api/sessions/current/finish', json={'state': 'completed'}, headers=HEADERS)
    assert client.delete(ADMIN + '/replay', headers=HEADERS).json()['removed'] == 1
    assert store.entries() == []
    assert asset_path(app.state.settings.data_root, 'originals', UUID(original['id'])).read_bytes() == source
    assert asset_path(app.state.settings.data_root, 'ai-generated', real.id).is_file()


def test_live_test_calls_have_their_own_cap(developer_booth, monkeypatch):
    app, client = developer_booth
    app.state.settings.gemini_api_key = ai_providers.Settings(gemini_api_key='not-a-real-key').gemini_api_key
    async def availability(_): return True, 'ready'
    monkeypatch.setattr(ai_photos, 'available', availability)
    with app.state.db() as db:
        previous = live_test_count(db, app.state.settings, datetime.now(UTC))
    app.state.settings.developer_live_daily_cap = previous + 1
    calls = []
    async def fake_live(self, *args):
        calls.append('fake'); return await ai_providers.MockProvider(0).generate(*args)
    monkeypatch.setattr(ai_providers.GeminiProvider, 'generate', fake_live)
    enable(app, client, mode='live'); photo = sample(client)
    assert queue(client, photo, provider='gemini').status_code == 202
    drain(app); assert calls == ['fake']
    assert queue(client, photo, provider='gemini').status_code == 429
    assert calls == ['fake']


def test_live_quota_reset_restores_calls_preserves_history_and_survives_restart(developer_booth, monkeypatch):
    app, client = developer_booth
    async def availability(_): return True, 'ready'
    monkeypatch.setattr(ai_photos, 'available', availability)
    calls = []
    async def fake_live(self, *args):
        calls.append('fake'); return await ai_providers.MockProvider(0).generate(*args)
    monkeypatch.setattr(ai_providers.GeminiProvider, 'generate', fake_live)
    with app.state.db() as db:
        baseline = live_test_count(db, app.state.settings, datetime.now(UTC))
    app.state.settings.developer_live_daily_cap = baseline + 1
    enable(app, client, mode='live'); photo = sample(client)
    assert queue(client, photo, provider='gemini').status_code == 202
    job_id = drain(app)
    assert queue(client, photo, provider='gemini').status_code == 429
    with app.state.db.begin() as db:
        # Customer calls and local test attempts must never be forgiven or removed by this control.
        for provider, is_test in [('gemini', False), ('mock', True)]:
            db.add(AIUsage(id=uuid4(), job_id=job_id, provider=provider, model='test',
                started_at=datetime.now(UTC), outcome='completed', is_test=is_test))
    with app.state.db() as db:
        history = {row.id: (row.started_at, row.outcome, row.provider, row.is_test)
                   for row in db.scalars(select(AIUsage))}
        customer_count = day_count(db, app.state.settings, datetime.now(UTC))
    app.state.settings.developer_live_daily_cap = 1
    response = client.post(ADMIN + '/live-quota/reset', headers=HEADERS)
    assert response.status_code == 200, response.text
    assert response.json()['live_daily_remaining'] == 1
    assert response.json()['active_session'] is True
    with app.state.db() as db:
        assert live_test_count(db, app.state.settings, datetime.now(UTC)) == 0
        assert day_count(db, app.state.settings, datetime.now(UTC)) == customer_count
        assert history == {row.id: (row.started_at, row.outcome, row.provider, row.is_test)
                           for row in db.scalars(select(AIUsage))}
        reset = db.scalar(select(DeveloperLiveQuotaReset).order_by(DeveloperLiveQuotaReset.reset_at.desc()).limit(1))
        assert db.get(AdminUser, reset.admin_user_id).username == client.get('/api/admin/overview').json()['username']
    assert queue(client, photo, provider='gemini').status_code == 202
    drain(app)
    assert calls == ['fake', 'fake']
    assert queue(client, photo, provider='gemini').status_code == 429
    restarted = main.create_app(app.state.settings)
    with TestClient(restarted, base_url=BASE):
        with restarted.state.db() as db:
            assert live_test_count(db, app.state.settings, datetime.now(UTC)) == 1


def test_live_quota_reset_keeps_queued_reservations_and_expires_at_midnight(developer_booth, monkeypatch):
    app, client = developer_booth
    async def availability(_): return True, 'ready'
    monkeypatch.setattr(ai_photos, 'available', availability)
    with app.state.db() as db:
        baseline = live_test_count(db, app.state.settings, datetime.now(UTC))
    app.state.settings.developer_live_daily_cap = baseline + 2
    enable(app, client, mode='live'); photo = sample(client)
    queued = queue(client, photo, provider='gemini'); assert queued.status_code == 202
    app.state.settings.developer_live_daily_cap = 2
    response = client.post(ADMIN + '/live-quota/reset', headers=HEADERS)
    assert response.status_code == 200 and response.json()['live_daily_remaining'] == 1
    assert client.get(PHOTOS + '/ai', params={'asset_id': photo['id']}).json()['daily_remaining'] == 1
    tomorrow = usage_day(app.state.settings, datetime.now(UTC)) + timedelta(days=1)
    # Roll back the artificial future timestamps when this session closes.
    with app.state.db() as db:
        tomorrow_baseline = live_test_count(db, app.state.settings, tomorrow + timedelta(hours=1))
        admin = db.scalar(select(AdminUser).where(AdminUser.username == client.get('/api/admin/overview').json()['username']))
        db.add(AIUsage(id=uuid4(), job_id=UUID(queued.json()['id']), provider='gemini', model='test',
            started_at=tomorrow + timedelta(minutes=30), outcome='completed', is_test=True))
        db.add(DeveloperLiveQuotaReset(reset_at=tomorrow - timedelta(seconds=1), admin_user_id=admin.id))
        db.flush()
        # Yesterday's reset must not hide today's calls.
        assert live_test_count(db, app.state.settings, tomorrow + timedelta(hours=1)) == tomorrow_baseline + 1


def test_explicit_replay_fallback_is_capped_but_cache_hits_are_free(developer_booth, monkeypatch):
    app, client = developer_booth
    app.state.settings.developer_replay_allow_live = True
    app.state.settings.gemini_api_key = ai_providers.Settings(gemini_api_key='not-a-real-key').gemini_api_key
    with app.state.db() as db:
        baseline = live_test_count(db, app.state.settings, datetime.now(UTC))
    app.state.settings.developer_live_daily_cap = baseline + 1
    calls = []
    async def fake_live(self, *args):
        calls.append('local substitute'); return await ai_providers.MockProvider(0).generate(*args)
    monkeypatch.setattr(ai_providers.GeminiProvider, 'generate', fake_live)
    enable(app, client, mode='replay'); photo = sample(client)
    queued = queue(client, photo, provider='gemini'); assert queued.status_code == 202
    first = drain(app)
    # Explicit saving is still required after a live fallback.
    assert ReplayStore(app.state.settings).entries() == []
    assert client.post(f'{ADMIN}/replay/{first}', headers=HEADERS).status_code == 200
    assert queue(client, photo, provider='gemini').status_code == 202
    hit = drain(app)
    assert client.get(f'{PHOTOS}/ai/jobs/{hit}').json()['state'] == 'completed'
    assert queue(client, photo, theme='astronaut', provider='gemini').status_code == 202
    miss = drain(app)
    assert client.get(f'{PHOTOS}/ai/jobs/{miss}').json()['messages'][0]['key'] == 'ai.status.testLimit'
    assert calls == ['local substitute']
    with app.state.db() as db:
        assert live_test_count(db, app.state.settings, datetime.now(UTC)) == baseline + 1


def test_physical_printing_requires_separate_arming_and_is_disarmed_on_restart(developer_booth, monkeypatch):
    app, client = developer_booth
    app.state.settings.printer_name = 'Local test substitute'
    assert client.put(ADMIN, json={'enabled': True}, headers=HEADERS).status_code == 200
    assert not client.get(ADMIN).json()['real_printing']
    assert client.put(ADMIN, json={'enabled': True, 'real_printing': True}, headers=HEADERS).status_code == 200
    assert client.post('/api/sessions', headers=HEADERS).json()['is_test']
    photo = sample(client)
    calls = []
    def fake_spool(*args):
        calls.append(args); return printing.SpoolResult(printing.PrintState.SENT, 'Local spool substitute')
    monkeypatch.setattr(printing, 'windows_job', fake_spool)
    assert client.post(PHOTOS + '/print-jobs', json={'asset_id': photo['id'], 'kind': 'original'}, headers=HEADERS).status_code == 202
    printing.process_print_queue(app.state.settings, app.state.db, app.state.developer)
    assert len(calls) == 1
    second = sample(client, 'landscape')
    queued = client.post(PHOTOS + '/print-jobs', json={'asset_id': second['id'], 'kind': 'original'}, headers=HEADERS)
    assert queued.status_code == 202
    app.state.developer.reset()
    printing.process_print_queue(app.state.settings, app.state.db, app.state.developer)
    assert len(calls) == 1
    assert asset_path(app.state.settings.data_root, 'test-prints', UUID(queued.json()['id'])).is_file()
    assert not app.state.developer.enabled and not app.state.developer.real_printing
