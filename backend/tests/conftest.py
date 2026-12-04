"""All test applications are offline mocks, even on a booth with a configured live key."""

import httpx
import pytest


@pytest.fixture(autouse=True)
def never_use_live_ai(monkeypatch):
    monkeypatch.setenv("PHOTOBOOTH_AI_PROVIDER", "mock")
    monkeypatch.setenv("PHOTOBOOTH_AI_MOCK_PREVIEW", "0")
    monkeypatch.setenv("PHOTOBOOTH_GEMINI_API_KEY", "")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    sync = httpx.HTTPTransport.handle_request
    async_send = httpx.AsyncHTTPTransport.handle_async_request

    def guarded(self, request):
        if request.url.host not in {"localhost", "127.0.0.1", "::1"}:
            pytest.fail("Tests must not send requests to external services")
        return sync(self, request)

    async def guarded_async(self, request):
        if request.url.host not in {"localhost", "127.0.0.1", "::1"}:
            pytest.fail("Tests must not send requests to external services")
        return await async_send(self, request)

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", guarded)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", guarded_async)
    # The official Drive SDK uses httplib2 and requests rather than httpx.
    import httplib2
    import requests
    from urllib.parse import urlsplit
    drive_send = httplib2.Http.request
    oauth_send = requests.Session.request

    def guarded_drive(self, uri, *args, **kwargs):
        if urlsplit(uri).hostname not in {"localhost", "127.0.0.1", "::1"}:
            pytest.fail("Tests must not send requests to Google Drive")
        return drive_send(self, uri, *args, **kwargs)

    def guarded_oauth(self, method, url, *args, **kwargs):
        if urlsplit(url).hostname not in {"localhost", "127.0.0.1", "::1"}:
            pytest.fail("Tests must not send OAuth requests to external services")
        return oauth_send(self, method, url, *args, **kwargs)

    monkeypatch.setattr(httplib2.Http, "request", guarded_drive)
    monkeypatch.setattr(requests.Session, "request", guarded_oauth)
