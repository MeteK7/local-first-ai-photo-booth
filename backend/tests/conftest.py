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
