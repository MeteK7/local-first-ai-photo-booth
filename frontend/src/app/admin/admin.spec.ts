import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeveloperState } from '../shared/developer-state';
import { I18n } from '../shared/i18n';
import { KioskState } from '../shared/kiosk-state';
import { Admin } from './admin';
import { RecentSessions } from './recent-sessions';

function health(http: HttpTestingController) {
  http.expectOne('/api/health/ready').flush({ database: 'ready', storage: 'ready' });
  http.expectOne('/api/admin/camera/settings').flush({ mode: 'auto', state: 'ready', active_camera: 'nikon', capture: true });
  http.expectOne('/api/admin/printer/settings').flush({ printer: null, capabilities: null });
  http.expectOne('/api/admin/qr/settings').flush({ mode: 'local', connection: { state: 'not-configured' } });
}
function report() {
  return { timezone: 'Europe/Istanbul', summary: { sessions: 0, captures: 0, single_captures: 0, multi_captures: 0, completed: 0, completion_rate: null },
    hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: 0 })), peak_hours: [], peak_count: 0, experiences: [],
    history: { page: 1, page_size: 5, pages: 1, total: 0, items: [] }, updated_at: '2026-12-18T12:00:00Z' };
}
async function setup(locked = false) {
  const kiosk = { status: signal({ enabled: true, locked, idle_minutes: 10 }), unavailable: signal(false), lock: vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({ providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting(),
    { provide: KioskState, useValue: kiosk }, { provide: DeveloperState, useValue: { status: signal({ enabled: false }) } }] });
  TestBed.inject(I18n).select('en');
  const fixture = TestBed.createComponent(Admin);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  if (locked) http.expectOne('/api/admin/overview').flush({}, { status: 401, statusText: 'Unauthorized' });
  else http.expectOne('/api/admin/overview').flush({ username: 'operator', database: 'ready', camera: 'ready', storage: 'fixture storage', sessions: [] });
  await Promise.resolve(); await Promise.resolve(); fixture.detectChanges();
  if (!locked) health(http);
  await fixture.whenStable(); fixture.detectChanges();
  return { fixture, http, kiosk, component: fixture.componentInstance, element: fixture.nativeElement as HTMLElement };
}

describe('Administration sections', () => {
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); TestBed.resetTestingModule(); });

  it('keeps all settings and analytics inaccessible before authentication', async () => {
    const { fixture, element, http } = await setup(true);
    expect(element.querySelector('[role=tablist]')).toBeNull();
    expect(element.querySelector('app-kiosk-controls')).not.toBeNull();
    expect(element.querySelector('app-developer-settings')).toBeNull();
    http.expectNone('/api/health/ready');
    http.expectNone('/api/admin/qr/settings');
    fixture.destroy();
  });

  it('opens Overview first and preserves the Sessions instance and filters across section and language switches', async () => {
    const { fixture, element, http, component } = await setup();
    expect(element.querySelectorAll('[role=tab]')).toHaveLength(5);
    expect(element.querySelector('app-recent-sessions')).toBeNull();
    expect(element.querySelector('app-developer-settings')).toBeNull();
    component.selectSection('sessions'); fixture.detectChanges();
    http.expectOne(request => request.url === '/api/admin/sessions').flush(report());
    await fixture.whenStable(); fixture.detectChanges();
    const sessions = fixture.debugElement.query(By.directive(RecentSessions)).componentInstance as RecentSessions;
    sessions.changePeriod('yesterday');
    http.expectOne(request => request.url === '/api/admin/sessions').flush(report());
    await fixture.whenStable(); fixture.detectChanges();
    component.selectSection('overview'); fixture.detectChanges(); health(http);
    await fixture.whenStable(); fixture.detectChanges();
    expect(element.querySelector('#admin-panel-sessions')?.hasAttribute('hidden')).toBe(true);
    TestBed.inject(I18n).select('tr');
    component.selectSection('sessions'); fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(RecentSessions)).componentInstance).toBe(sessions);
    expect(sessions.filters().period).toBe('yesterday');
    expect(element.querySelector('[role=tab][aria-selected=true]')?.textContent).toContain('Oturumlar');
    http.expectNone('/api/admin/sessions');
    fixture.destroy();
  });

  it('supports tab keyboard navigation and destroys cached maintenance content when authorization is lost', async () => {
    const { fixture, component, http, kiosk, element } = await setup();
    component.tabKey(new KeyboardEvent('keydown', { key: 'End' })); fixture.detectChanges();
    http.expectOne('/api/admin/developer').flush({ enabled: false, replay_results: [], replay_entries: 0 });
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.activeSection()).toBe('maintenance');
    expect(element.textContent).toContain('fixture storage');
    expect(element.querySelector('app-developer-settings')).not.toBeNull();
    kiosk.status.update(status => ({ ...status, locked: true })); fixture.detectChanges();
    expect(element.querySelector('[role=tablist]')).toBeNull();
    expect(element.querySelector('app-developer-settings')).toBeNull();
    fixture.destroy();
  });
});
