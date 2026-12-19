import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18n } from '../shared/i18n';
import { RecentSessions } from './recent-sessions';
import { SessionDetail, SessionReport, SessionReportApi } from './session-report-api';

const id = '621482ab-a374-4e22-814e-88c88ef566d0';
function report(): SessionReport {
  return { timezone: 'Europe/Istanbul', updated_at: '2026-12-13T14:38:24Z', from_date: null, to_date_exclusive: null,
    experiences: ['single', 'filmstrip'], summary: { sessions: 84, captures: 216, single_captures: 48, multi_captures: 168,
      completed: 74, completion_rate: 88.1 }, hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: hour === 17 ? 16 : 0 })),
    peak_hours: [17], peak_count: 16,
    history: { page: 1, pages: 17, total: 84, page_size: 5, items: [{ id, started_at: '2026-12-13T14:38:24Z',
      experience: 'filmstrip', theme: { parts: [{ key: 'studio.experience.signature-strip.name' }], source: 'template' }, captures: 5, status: 'completed' }] } };
}
function detail(): SessionDetail {
  return { ...report().history.items[0], duration_seconds: 154, duration_is_limit: false, interface_locale: 'tr', retakes: 1,
    final_images: 1, known_final_images: 1, timezone: 'Europe/Istanbul', outcomes: {
      photography: { state: 'successful', counts: {} }, ai: { state: 'not_requested', counts: {} },
      printing: { state: 'job_submitted', counts: { submitted: 1 } }, qr: { state: 'link_created', counts: {} }, cloud: { state: 'successful', counts: {} } } };
}
async function setup(locale: 'en' | 'tr' = 'en') {
  const api = { report: vi.fn(async (filters) => {
    const data = report(); data.history.page = filters.page; data.history.page_size = filters.page_size; return data;
  }), detail: vi.fn(async () => detail()) };
  TestBed.configureTestingModule({ providers: [provideTranslateService(), { provide: SessionReportApi, useValue: api }] });
  TestBed.inject(I18n).select(locale);
  const fixture = TestBed.createComponent(RecentSessions);
  fixture.detectChanges(); await Promise.resolve(); fixture.detectChanges();
  const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  return { fixture, component: fixture.componentInstance, api, element: fixture.nativeElement as HTMLElement };
}

describe('Recent Sessions reporting', () => {
  afterEach(() => {
    vi.useRealTimers(); TestBed.resetTestingModule();
    localStorage.removeItem('photo-booth.language.kiosk'); localStorage.removeItem('photo-booth.language.admin');
  });

  it('renders the approved component arrangement with real hourly buckets and timezone', async () => {
    const { fixture, element, api } = await setup();
    expect(api.report).toHaveBeenCalledWith(expect.objectContaining({ period: 'today', page: 1, page_size: 5 }));
    expect(element.querySelectorAll('.kpi-card')).toHaveLength(4);
    expect(element.querySelectorAll('.usage-bar')).toHaveLength(3);
    expect(element.querySelectorAll('.peak-bar')).toHaveLength(1);
    expect(element.textContent).toContain('17:00–18:00');
    expect(element.textContent).toContain('Single: 48');
    expect(element.textContent).toContain('Multi: 168');
    expect(element.textContent).toContain('17:38');
    expect(element.textContent).toContain('Europe/Istanbul');
    expect(element.querySelectorAll('.pagination button[aria-current=page]')).toHaveLength(1);
    expect(element.textContent).not.toContain('Illustrative preview');
    fixture.destroy();
  });

  it('preserves filters and the selected page during periodic refresh and stops on destruction', async () => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    const { fixture, component, api } = await setup();
    component.setFilters({ period: 'last7', status: 'completed', experience: 'filmstrip', q: '6214', page: 3 });
    await Promise.resolve(); fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(30000);
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ period: 'last7', page: 3, q: '6214', status: 'completed', experience: 'filmstrip' }));
    expect(component.filters().page).toBe(3);
    const count = api.report.mock.calls.length;
    fixture.destroy(); await vi.advanceTimersByTimeAsync(60000);
    expect(api.report).toHaveBeenCalledTimes(count);
  });

  it('debounces UUID search, resets pagination on filtering, and validates custom dates', async () => {
    vi.useFakeTimers();
    const { fixture, component, api } = await setup();
    component.setFilters({ page: 3 }); await Promise.resolve();
    component.searchChanged('6214');
    await vi.advanceTimersByTimeAsync(299);
    expect(api.report.mock.lastCall?.[0].q).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ q: '6214', page: 1 }));
    component.changePeriod('custom'); component.fromDate = '2026-12-20'; component.toDate = '2026-12-01';
    const calls = api.report.mock.calls.length; component.applyDates();
    expect(component.dateError()).toBe(true); expect(api.report).toHaveBeenCalledTimes(calls);
    component.toDate = '2026-12-25'; component.applyDates();
    expect(api.report).toHaveBeenLastCalledWith(expect.objectContaining({ period: 'custom', from_date: '2026-12-20', to_date: '2026-12-25' }));
    fixture.destroy();
  });

  it('opens details, copies the full UUID, shows precise outcomes, and closes the dialog', async () => {
    const { fixture, component, api, element } = await setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await component.openDetails(report().history.items[0]); fixture.detectChanges();
    expect(api.detail).toHaveBeenCalledWith(id);
    expect(element.querySelector('dialog')?.open).toBe(true);
    const dialog = element.querySelector('dialog')!;
    expect(dialog.textContent).toContain('13 December 2026 · 17:38:24');
    expect(dialog.textContent).toContain('2m 34s');
    expect(dialog.textContent).toContain('Turkish');
    expect(dialog.textContent).toContain('Job submitted');
    expect(dialog.textContent).toContain('Link created');
    expect(dialog.querySelectorAll('.outcome-row')).toHaveLength(5);
    expect(dialog.querySelectorAll('.detail-statistics article')).toHaveLength(3);
    await component.copyId(); expect(writeText).toHaveBeenCalledWith(id);
    component.closeDetails(); expect(dialog.open).toBe(false);
    fixture.destroy();
  });

  it('localizes the entire report and preserves unavailable historical information', async () => {
    const { fixture, component, api, element } = await setup('tr');
    api.detail.mockResolvedValue({ ...detail(), interface_locale: null, final_images: null, known_final_images: 0,
      outcomes: { ...detail().outcomes, qr: { state: 'unavailable', counts: {} } } });
    await component.openDetails(report().history.items[0]); fixture.detectChanges();
    expect(element.textContent).toContain('Müşteri oturumları');
    expect(element.textContent).toContain('Oturum ayrıntıları');
    expect(element.textContent).toContain('13 Aralık 2026');
    expect(element.querySelector('.outcomes')?.textContent).toContain('Bilgi yok');
    expect(element.querySelectorAll('.detail-statistics strong')[2].textContent).toBe('—');
    fixture.destroy();
  });

  it('keeps loaded data visible after a failed refresh and ignores stale responses', async () => {
    const { fixture, component, api } = await setup();
    api.report.mockRejectedValueOnce(new Error('offline'));
    await component.refresh();
    expect(component.report()?.summary.sessions).toBe(84); expect(component.error()).not.toBeNull();
    let resolveOld!: (value: SessionReport) => void;
    api.report.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    const old = component.refresh();
    component.setFilters({ period: 'last30' }); await Promise.resolve();
    const stale = report(); stale.summary.sessions = 999; resolveOld(stale); await old;
    expect(component.report()?.summary.sessions).toBe(84);
    fixture.destroy();
  });
});
