import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KioskState, KioskStatus } from './kiosk-state';

const url = '/api/admin/kiosk';
const locked: KioskStatus = { enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' };
const unlocked: KioskStatus = { ...locked, locked: false, expires_at: new Date(Date.now() + 600000).toISOString() };

function setup() {
  const router = { navigateByUrl: vi.fn().mockResolvedValue(true) };
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Router, useValue: router }] });
  return { state: TestBed.inject(KioskState), http: TestBed.inject(HttpTestingController), router };
}

describe('Kiosk authorization state', () => {
  afterEach(() => vi.useRealTimers());

  it('never unlocks from frontend state after rejected credentials', async () => {
    const { state, http } = setup();
    state.status.set(locked);
    const result = state.unlock('operator', 'incorrect').catch(error => error);
    const request = http.expectOne(`${url}/unlock`);
    expect(request.request.body).toEqual({ username: 'operator', password: 'incorrect' });
    request.flush({ detail: 'The username or password is incorrect.' }, { status: 401, statusText: 'Unauthorized' });
    expect((await result).status).toBe(401);
    expect(state.status()?.locked).toBe(true);
    http.verify();
  });

  it('requires server status before entering maintenance and relocks to the session route', async () => {
    const { state, http, router } = setup();
    state.status.set(locked);
    const opening = state.unlock('operator', 'test-password');
    http.expectOne(`${url}/unlock`).flush({ username: 'operator' });
    await Promise.resolve();
    expect(state.status()?.locked).toBe(true);
    http.expectOne(`${url}/status`).flush(unlocked);
    await opening;
    expect(state.status()?.locked).toBe(false);
    const closing = state.lock();
    const lockRequest = http.expectOne(`${url}/lock`);
    expect(lockRequest.request.method).toBe('POST');
    lockRequest.flush(null);
    await Promise.resolve();
    http.expectOne(`${url}/status`).flush(locked);
    await closing;
    expect(router.navigateByUrl).toHaveBeenCalledWith('/session', { replaceUrl: true });
    http.verify();
  });

  it('revokes on the server before navigating and ignores an earlier stale status response', async () => {
    const { state, http, router } = setup();
    state.status.set(unlocked);
    const earlier = state.refresh();
    const earlierRequest = http.expectOne(`${url}/status`);
    const closing = state.lock();
    http.expectOne(`${url}/lock`).flush(null);
    await Promise.resolve();
    http.expectOne(`${url}/status`).flush(locked);
    await closing;
    earlierRequest.flush(unlocked);
    await earlier;
    expect(state.status()?.locked).toBe(true);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/session', { replaceUrl: true });
    http.verify();
  });

  it('does not treat status polling as administrator input and hides maintenance when status fails', async () => {
    const { state, http, router } = setup();
    state.status.set(unlocked);
    const reading = state.refresh();
    http.expectOne(`${url}/status`).flush({}, { status: 503, statusText: 'Unavailable' });
    await reading;
    expect(state.status()?.locked).toBe(true);
    expect(state.unavailable()).toBe(true);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/session', { replaceUrl: true });
    http.expectNone(`${url}/activity`);
    http.verify();
  });

  it('checks server expiry without input and does not renew the lease', async () => {
    vi.useFakeTimers();
    const { state, http, router } = setup();
    const reading = state.refresh();
    http.expectOne(`${url}/status`).flush({ ...unlocked, expires_at: new Date(Date.now() + 1000).toISOString() });
    await reading;
    await vi.advanceTimersByTimeAsync(1000);
    http.expectOne(`${url}/status`).flush(locked);
    await Promise.resolve();
    expect(state.status()?.locked).toBe(true);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/session', { replaceUrl: true });
    http.expectNone(`${url}/activity`);
    http.verify();
  });
});
