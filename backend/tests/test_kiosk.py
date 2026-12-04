import json
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.admin import AdminUser
from app.kiosk import KioskMode
from app.main import create_app
from app.security import hash_password, token_digest
from app.sessions import BoothSession, State
from test_foundation import BASE, HEADERS, settings


def runtime(tmp_path):
    now = [datetime.now(UTC)]
    config = SimpleNamespace(data_root=tmp_path, kiosk_enabled=True, kiosk_admin_idle_minutes=2)
    return KioskMode(config, lambda: now[0]), now


def test_lease_starts_locked_and_expires_without_polling_extending_it(tmp_path):
    mode, now = runtime(tmp_path)
    assert not mode.permits('old-cookie')
    mode.grant('digest', uuid4(), now[0] + timedelta(hours=4))
    assert mode.permits('digest')
    assert not mode.permits('another-browser')
    now[0] += timedelta(seconds=119)
    assert mode.permits('digest')
    now[0] += timedelta(seconds=1)
    assert not mode.permits('digest')
    with pytest.raises(HTTPException) as expired:
        mode.touch('digest')
    assert expired.value.status_code == 401
    events = [json.loads(row)['event'] for row in (tmp_path / 'kiosk-audit.jsonl').read_text().splitlines()]
    assert events == ['unlock_success', 'idle_relock']


def test_activity_cannot_extend_absolute_login_lifetime_and_restart_locks(tmp_path):
    mode, now = runtime(tmp_path)
    mode.grant('digest', uuid4(), now[0] + timedelta(minutes=3))
    now[0] += timedelta(seconds=90)
    mode.touch('digest')
    assert mode.deadline == now[0] + timedelta(seconds=90)
    assert not KioskMode(mode.settings).permits('digest')
    now[0] += timedelta(seconds=90)
    assert not mode.permits('digest')


def test_audit_failure_cannot_grant_access_and_cleanup_failure_cannot_keep_it(tmp_path):
    mode, now = runtime(tmp_path)
    path = tmp_path / 'kiosk-audit.jsonl'
    path.mkdir()
    with pytest.raises(HTTPException) as unavailable:
        mode.grant('digest', uuid4(), now[0] + timedelta(hours=4))
    assert unavailable.value.status_code == 503
    assert not mode.permits('digest')
    path.rmdir()
    mode.grant('digest', uuid4(), now[0] + timedelta(hours=4))
    def failed_cleanup():
        raise OSError('cleanup unavailable')
    mode.on_lock = failed_cleanup
    with pytest.raises(OSError):
        mode.relock('operator_relock')
    assert not mode.permits('digest')


@pytest.fixture
def booth(settings):
    app = create_app(settings.model_copy(update={'kiosk_enabled': True, 'kiosk_admin_idle_minutes': 2}))
    name, password = f'kiosk-{uuid4()}', token_urlsafe(24)
    with app.state.db.begin() as db:
        db.add(AdminUser(username=name, password_hash=hash_password(password)))
    with TestClient(app, base_url=BASE) as client:
        yield app, client, {'username': name, 'password': password}


@pytest.mark.postgres
def test_unlock_lock_cookie_replay_refresh_and_customer_session(booth):
    app, client, credentials = booth
    assert client.get('/api/admin/kiosk/status').json()['locked']
    assert client.get('/api/admin/overview').status_code == 401
    assert client.post('/api/admin/kiosk/activity', headers=HEADERS).status_code == 401
    assert client.post('/api/admin/kiosk/unlock', json=credentials).status_code == 403
    assert client.post('/api/admin/kiosk/unlock', json={**credentials, 'password': 'wrong'}, headers=HEADERS).status_code == 401
    assert client.get('/api/admin/kiosk/status').json()['locked']
    response = client.post('/api/admin/kiosk/unlock', json=credentials, headers=HEADERS)
    assert response.status_code == 200
    cookie = response.headers['set-cookie'].lower()
    assert 'httponly' in cookie and 'samesite=strict' in cookie and 'max-age' not in cookie
    token = client.cookies.get('booth_admin')
    for _ in range(2):
        assert client.get('/api/admin/overview').status_code == 200
        assert client.get('/api/admin/kiosk/status').json()['locked'] is False
    session = client.post('/api/sessions', headers=HEADERS).json()['id']
    assert client.post('/api/admin/kiosk/lock', headers=HEADERS).status_code == 204
    client.cookies.set('booth_admin', token, path='/api/admin')
    assert client.get('/api/admin/overview').status_code == 401
    assert client.get('/api/admin/camera/settings').status_code == 401
    assert client.get('/api/admin/developer').status_code == 401
    assert client.get('/api/sessions/current').json()['id'] == session
    audit = (app.state.settings.data_root / 'kiosk-audit.jsonl').read_text()
    assert 'unlock_failure' in audit and 'unlock_success' in audit and 'operator_relock' in audit
    assert credentials['password'] not in audit and token not in audit and token_digest(token) not in audit


@pytest.mark.postgres
def test_idle_and_backend_restart_reject_previous_token(booth):
    app, client, credentials = booth
    client.post('/api/admin/login', json=credentials, headers=HEADERS).raise_for_status()
    token = client.cookies.get('booth_admin')
    deadline = app.state.kiosk.deadline
    app.state.kiosk.clock = lambda: deadline + timedelta(seconds=1)
    assert client.get('/api/admin/overview').status_code == 401
    assert client.get('/api/admin/kiosk/status').json()['locked']
    assert client.post('/api/admin/kiosk/activity', headers=HEADERS).status_code == 401
    # A restart rejects even a still-valid database login and a copied browser cookie.
    app.state.kiosk.clock = lambda: datetime.now(UTC)
    client.post('/api/admin/login', json=credentials, headers=HEADERS).raise_for_status()
    token = client.cookies.get('booth_admin')
    with TestClient(create_app(app.state.settings), base_url=BASE) as restarted:
        restarted.cookies.set('booth_admin', token, path='/api/admin')
        assert restarted.get('/api/admin/overview').status_code == 401
        assert restarted.get('/api/admin/kiosk/status').json()['locked']


@pytest.mark.postgres
def test_failed_authentication_throttled_and_new_unlock_invalidates_other_browser(booth):
    app, client, credentials = booth
    for _ in range(8):
        assert client.post('/api/admin/kiosk/unlock', json={**credentials, 'password': 'wrong'}, headers=HEADERS).status_code == 401
    assert client.post('/api/admin/login', json=credentials, headers=HEADERS).status_code == 429
    assert client.get('/api/admin/kiosk/status').json()['locked']
    assert 'unlock_throttled' in (app.state.settings.data_root / 'kiosk-audit.jsonl').read_text()
    app.state.login_throttle.clear()
    client.post('/api/admin/login', json=credentials, headers=HEADERS).raise_for_status()
    previous = client.cookies.get('booth_admin')
    client.cookies.clear()
    client.post('/api/admin/kiosk/unlock', json=credentials, headers=HEADERS).raise_for_status()
    current = client.cookies.get('booth_admin')
    client.cookies.clear()
    client.cookies.set('booth_admin', previous, path='/api/admin')
    assert client.get('/api/admin/overview').status_code == 401
    client.cookies.clear()
    client.cookies.set('booth_admin', current, path='/api/admin')
    assert client.get('/api/admin/overview').status_code == 200


@pytest.mark.postgres
def test_relock_disables_developer_mode_and_cancels_only_test_sessions(booth):
    app, client, credentials = booth
    with app.state.db.begin() as db:
        for session in db.scalars(select(BoothSession).where(BoothSession.state == State.ACTIVE)):
            session.finish(State.CANCELED, datetime.now(UTC))
    client.post('/api/admin/kiosk/unlock', json=credentials, headers=HEADERS).raise_for_status()
    client.put('/api/admin/developer', json={'enabled': True}, headers=HEADERS).raise_for_status()
    created = client.post('/api/sessions', headers=HEADERS)
    assert created.json()['is_test'] is True
    client.post('/api/admin/kiosk/lock', headers=HEADERS).raise_for_status()
    assert not app.state.developer.enabled
    assert client.get('/api/sessions/current').json() is None
    with app.state.db() as db:
        from uuid import UUID
        assert db.get(BoothSession, UUID(created.json()['id'])).state == State.CANCELED
