import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeveloperState } from '../shared/developer-state';
import { I18n } from '../shared/i18n';
import { KioskState } from '../shared/kiosk-state';
import { AdminOverview } from './admin-overview';

const urls = { health: '/api/health/ready', camera: '/api/admin/camera/settings', printer: '/api/admin/printer/settings', delivery: '/api/admin/qr/settings' };
const camera = { mode: 'auto', state: 'ready', active_camera: 'nikon', model: 'Nikon D5600', capture: true, live_view: true };
const printer = { printer: 'Photo printer', capabilities: { driver: 'Fixture driver', paper: '4 x 6' }, detail: null };
const delivery = { mode: 'google-drive', connection: { state: 'authorized', account: 'booth@example.invalid' } };

function setup(locale: 'en' | 'tr' = 'en') {
  const developer = { status: signal({ enabled: false }) };
  TestBed.configureTestingModule({ providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting(),
    { provide: KioskState, useValue: { status: signal({ enabled: true, locked: false }) } },
    { provide: DeveloperState, useValue: developer }] });
  TestBed.inject(I18n).select(locale);
  const fixture = TestBed.createComponent(AdminOverview);
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, http, developer, element: fixture.nativeElement as HTMLElement };
}

describe('Administration operational overview', () => {
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); TestBed.resetTestingModule(); });

  it('reports health without usage analytics and distinguishes driver access from physical readiness', async () => {
    const { fixture, http, element, component } = setup();
    http.expectOne(urls.health).flush({ database: 'ready', storage: 'ready' });
    http.expectOne(urls.camera).flush(camera);
    http.expectOne(urls.printer).flush(printer);
    http.expectOne(urls.delivery).flush(delivery);
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    await fixture.whenStable(); fixture.detectChanges();
    expect(element.querySelectorAll('.health-card')).toHaveLength(4);
    expect(element.textContent).toContain('Nikon D5600');
    expect(element.textContent).toContain('Driver available');
    expect(element.textContent).toContain('Physical printer readiness is not verified.');
    expect(element.querySelector('svg.activity-chart')).toBeNull();
    expect(element.textContent).not.toMatch(/Completion rate|Photos captured|Customer sessions/);
    http.expectNone('/api/admin/sessions');
    fixture.destroy();
  });

  it('uses known readiness failures from HTTP 503 and preserves independent successful checks', async () => {
    const { fixture, http, component } = setup();
    http.expectOne(urls.health).flush({ database: 'ready', storage: 'unavailable' }, { status: 503, statusText: 'Unavailable' });
    http.expectOne(urls.camera).flush(camera);
    http.expectOne(urls.printer).flush({}, { status: 503, statusText: 'Unavailable' });
    http.expectOne(urls.delivery).flush(delivery);
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    await fixture.whenStable();
    expect(component.state('database')).toBe('ready');
    expect(component.state('camera')).toBe('ready');
    expect(component.state('printer')).toBe('unknown');
    expect(component.warnings().map(item => item.key)).toEqual(expect.arrayContaining(['storageWarning', 'printerUnknown']));
    fixture.destroy();
  });

  it('does not treat unused Google Drive as a local-delivery outage or claim local phone connectivity', async () => {
    const { fixture, http, component, element, developer } = setup('tr');
    developer.status.set({ enabled: true });
    http.expectOne(urls.health).flush({ database: 'ready', storage: 'ready' });
    http.expectOne(urls.camera).flush({ ...camera, active_camera: 'logitech' });
    http.expectOne(urls.printer).flush(printer);
    http.expectOne(urls.delivery).flush({ mode: 'local', connection: { state: 'not-configured' } });
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.state('delivery')).toBe('configured');
    expect(component.warnings().map(item => item.key)).not.toContain('deliveryWarning');
    expect(component.warnings().map(item => item.key)).toEqual(expect.arrayContaining(['backupWarning', 'testingWarning']));
    expect(element.textContent).toContain('Sistem durumu');
    expect(element.textContent).toContain('telefon erişimini doğrulamaz');
    fixture.destroy();
  });

  it('requires capture capability and usable printer configuration before reporting availability', async () => {
    const { fixture, component, http } = setup();
    http.expectOne(urls.health).flush({ database: 'ready', storage: 'ready' });
    http.expectOne(urls.camera).flush({ ...camera, capture: false });
    http.expectOne(urls.printer).flush({ printer: 'Photo printer', capabilities: null });
    http.expectOne(urls.delivery).flush({ mode: 'google-drive', connection: { state: 'not-authorized' } });
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    await fixture.whenStable();
    expect(component.state('camera')).toBe('warning');
    expect(component.status('camera')).toBe('Needs attention');
    expect(component.state('printer')).toBe('warning');
    expect(component.state('delivery')).toBe('warning');
    fixture.destroy();
  });
});
