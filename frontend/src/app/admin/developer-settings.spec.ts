import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { DeveloperAdmin } from '../shared/api';
import { DeveloperState } from '../shared/developer-state';
import { I18n } from '../shared/i18n';
import { DeveloperSettings } from './developer-settings';

const url = '/api/admin/developer';
const state: DeveloperAdmin = {
  enabled: true, expires_at: null, pending_off: false, mode: 'live', active_session: true,
  real_printing: false, delay: 0, outcome: 'success', allow_live: false,
  live_daily_cap: 10, live_daily_remaining: 0, replay_entries: 0, replay_results: [],
  samples_folder: 'samples', prints_folder: 'prints',
};

async function setup() {
  TestBed.configureTestingModule({ providers: [
    provideTranslateService(), provideHttpClient(), provideHttpClientTesting(),
    { provide: DeveloperState, useValue: { refresh: vi.fn(async () => {}) } },
  ] });
  const fixture = TestBed.createComponent(DeveloperSettings);
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(I18n).select('en');
  fixture.detectChanges();
  http.expectOne(url).flush(state);
  await fixture.whenStable(); fixture.detectChanges();
  const button = [...fixture.nativeElement.querySelectorAll('button')].find(
    (element: HTMLButtonElement) => element.textContent?.includes('Reset daily live test-call allowance')) as HTMLButtonElement;
  return { fixture, http, button };
}

describe('Developer live test allowance', () => {
  it('resets during an active test session, refreshes the allowance and prevents duplicate requests', async () => {
    const { fixture, http, button } = await setup();
    expect(button.disabled).toBe(false);
    button.click(); fixture.detectChanges();
    expect(button.disabled).toBe(true);
    button.click();
    const request = http.expectOne(url + '/live-quota/reset');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({});
    const restored = { ...state, live_daily_remaining: 10 };
    request.flush(restored);
    await Promise.resolve();
    http.expectOne(url).flush(restored);
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Live test calls remaining today: 10');
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('Daily live test-call allowance reset');
    expect(button.disabled).toBe(true);
    http.verify(); fixture.destroy();
  });

  it('reports a failed reset and retains the current remaining count', async () => {
    const { fixture, http, button } = await setup();
    button.click();
    http.expectOne(url + '/live-quota/reset').flush({}, { status: 503, statusText: 'Unavailable' });
    await Promise.resolve();
    http.expectOne(url).flush(state);
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('Developer settings are temporarily unavailable');
    expect(fixture.nativeElement.querySelector('[role=status]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Live test calls remaining today: 0');
    expect(button.disabled).toBe(false);
    http.verify(); fixture.destroy();
  });
});
