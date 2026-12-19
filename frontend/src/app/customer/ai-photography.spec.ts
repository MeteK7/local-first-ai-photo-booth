import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AICatalog, AIJob } from '../shared/api';
import { I18n } from '../shared/i18n';
import { AIPhotography } from './ai-photography';
import { mockModalDialogs } from '../../testing/modal-dialog';
import { CreativeStudio } from './creative-studio';

const base = '/api/sessions/current/photos';
const photo = { id: 'selected-photo', width: 6000, height: 4000, byte_size: 100 };
const catalog: AICatalog = {
  enabled: true, reason: 'mock', provider: 'mock', remaining: 3, daily_remaining: 100,
  consent_version: 'current-notice', timeout_seconds: 120, jobs: [],
  themes: [{ id: 'scientist', names: { en: 'Scientist', tr: 'Bilim insanı' }, thumbnail: '/local-theme.svg' }],
};

async function setup(value: AICatalog | null = catalog) {
  TestBed.configureTestingModule({ providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(AIPhotography);
  fixture.componentRef.setInput('photo', photo);
  TestBed.inject(I18n).select('en');
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  const catalogRequest = http.expectOne(`${base}/ai?asset_id=selected-photo`);
  if (value) catalogRequest.flush(value);
  else catalogRequest.flush({}, { status: 503, statusText: 'Unavailable' });
  http.expectOne(`${base}/creative?asset_id=selected-photo`).flush([]);
  http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, http, component: fixture.componentInstance };
}

describe('AI photography additional path', () => {
  mockModalDialogs();
  afterEach(() => vi.useRealTimers());

  it('uses the supplied superhero portrait in the middle introduction slot with localized captions', async () => {
    const { fixture, http, component } = await setup();
    const middle = fixture.nativeElement.querySelectorAll('.example-portraits figure')[1] as HTMLElement;
    expect(middle.querySelector('img')!.getAttribute('src')).toBe('/assets/ai-examples/entry-superhero.webp');
    expect(middle.querySelector('figcaption')!.textContent).toBe('Superhero');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(middle.querySelector('figcaption')!.textContent).toBe('Süper kahraman');
    component.catalog.set({ ...catalog, themes: [...catalog.themes,
      { id: 'superhero', names: { en: 'Hero portrait', tr: 'Kahraman portresi' }, thumbnail: '/hero.svg' },
    ] });
    fixture.detectChanges();
    expect(middle.querySelector('figcaption')!.textContent).toBe('Kahraman portresi');
    expect(component.themeId()).toBe('');
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  it('waits for an explicit theme choice and preserves it across catalog refreshes', async () => {
    const available = { ...catalog, themes: [
      { id: 'time-machine', names: { en: 'Time Machine', tr: 'Zaman Makinesi' }, thumbnail: '/time.svg',
        year_selection: { min: 1920, max: 2026, default: 1970 } },
      ...catalog.themes,
    ] };
    const { fixture, http, component } = await setup(available);
    component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-ai-lookbook')).not.toBeNull(); });
    const first = fixture.nativeElement.querySelector('.theme-card') as HTMLButtonElement;
    expect(first.getAttribute('aria-label')).toBe('Time Machine');
    expect(component.themeId()).toBe('');
    expect(fixture.nativeElement.querySelectorAll('.theme-card[aria-pressed="true"]')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('input[type=range]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.create-action').disabled).toBe(true);
    await component.generate();
    http.expectNone(request => request.method === 'POST');
    first.click(); fixture.detectChanges();
    expect(component.themeId()).toBe('time-machine');
    expect(fixture.nativeElement.querySelector('input[type=range]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.create-action').disabled).toBe(false);
    const refresh = component.refresh();
    http.expectOne(`${base}/ai?asset_id=selected-photo`).flush(available);
    await refresh; fixture.detectChanges();
    expect(component.themeId()).toBe('time-machine');
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  it('submits the selected year only for Time Machine and uses a fresh request when the year changes', async () => {
    const { fixture, http, component } = await setup({ ...catalog, themes: [...catalog.themes,
      { id: 'time-machine', names: { en: 'Time Machine', tr: 'Zaman Makinesi' }, thumbnail: '/time.svg',
        year_selection: { min: 1920, max: 2026, default: 1970 } },
    ] });
    component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-ai-lookbook')).not.toBeNull(); });
    fixture.nativeElement.querySelector('.theme-card[aria-label="Time Machine"]').click(); fixture.detectChanges();
    const slider = fixture.nativeElement.querySelector('input[type=range]') as HTMLInputElement;
    slider.value = '1987'; slider.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(component.year()).toBe(1987);
    http.expectNone(request => request.method === 'POST');
    const first = component.generate();
    const generation = http.expectOne(`${base}/ai`);
    expect(generation.request.body).toMatchObject({ theme_id: 'time-machine', year: 1987, consent: true });
    const requestId = generation.request.body.request_id;
    generation.flush({}, { status: 503, statusText: 'Unavailable' }); await first;
    component.year.set(1950);
    const second = component.generate();
    const changed = http.expectOne(`${base}/ai`);
    expect(changed.request.body.year).toBe(1950);
    expect(changed.request.body.request_id).not.toBe(requestId);
    changed.flush({}, { status: 503, statusText: 'Unavailable' }); await second;
    component.themeId.set('scientist');
    const third = component.generate();
    const existing = http.expectOne(`${base}/ai`);
    expect(existing.request.body).not.toHaveProperty('year');
    existing.flush({}, { status: 503, statusText: 'Unavailable' }); await third;
    component.themeId.set('time-machine');
    component.year.set(1919); expect(component.canGenerate()).toBe(false);
    component.year.set(2027); expect(component.canGenerate()).toBe(false);
    component.year.set(1980.5); expect(component.canGenerate()).toBe(false);
    http.verify(); fixture.destroy();
  });

  it('restores Time Machine years in the saved gallery and subsequent selections', async () => {
    const job: AIJob = { id: 'saved-time-machine', kind: 'effect', state: 'completed', theme_id: 'time-machine', year: 1925,
      provider: 'mock', deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [job], themes: [
      { id: 'time-machine', names: { en: 'Time Machine', tr: 'Zaman Makinesi' }, thumbnail: '/time.svg',
        year_selection: { min: 1920, max: 2026, default: 1970 } },
    ] });
    component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.year()).toBe(1925);
    expect(fixture.nativeElement.querySelector('.version-description strong').textContent).toBe('Time Machine · 1925');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.version-description strong').textContent).toBe('Zaman Makinesi · 1925');
    http.verify(); fixture.destroy();
  });

  it('keeps Classic available and sends nothing before affirmative consent', async () => {
    const { fixture, http, component } = await setup();
    expect(component.mode()).toBe('choice');
    expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(true);
    expect(fixture.nativeElement.querySelector('.ai-choice-action').textContent).toContain('Choose an AI theme');
    component.open();
    fixture.detectChanges();
    expect(component.mode()).toBe('consent');
    expect(fixture.nativeElement.querySelector('.consent-copy p')).toBeNull();
    expect(fixture.nativeElement.querySelector('.consent-photograph figcaption')).toBeNull();
    const dialog = fixture.nativeElement.querySelector('.privacy-notice') as HTMLDialogElement;
    expect(dialog.open).toBe(false);
    fixture.nativeElement.querySelector('.privacy-notice-link').click(); fixture.detectChanges();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('nothing leaves this booth');
    expect(component.consented()).toBe(false);
    dialog.querySelector('button')!.click(); fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(component.consented()).toBe(false);
    component.continue();
    await component.generate();
    expect(component.mode()).toBe('consent');
    http.expectNone(request => request.method === 'POST');
    component.classic();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(false);
    expect(fixture.nativeElement.querySelector('a[download]').getAttribute('href')).toBe(`${base}/selected-photo/download`);
    http.verify();
    fixture.destroy();
  });

  it('discloses external processing and retention and switches theme names in place', async () => {
    const { fixture, http, component } = await setup({ ...catalog, provider: 'gemini' });
    component.open();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.consent-copy').textContent).not.toContain('55 days');
    fixture.nativeElement.querySelector('.privacy-notice-link').click(); fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('.privacy-notice') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('55 days');
    expect(dialog.textContent).toContain("Google's Gemini");
    const notice = Array.from(fixture.nativeElement.querySelectorAll('.consent-notice p') as NodeListOf<HTMLElement>).map(paragraph => paragraph.textContent!.trim()).join(' ');
    expect(notice).toBe(TestBed.inject(I18n).text('ai.consentText'));
    dialog.querySelector('button')!.click();
    component.consented.set(true);
    component.continue();
    fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('Scientist'); });
    TestBed.inject(I18n).select('tr');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Bilim insanı');
    expect(component.themeId()).toBe('');
    http.expectNone(request => request.method === 'POST');
    http.verify();
    fixture.destroy();
  });

  it('localizes the full notice separately from consent and preserves a checked choice when it is reopened', async () => {
    const { fixture, http, component } = await setup({ ...catalog, provider: 'gemini' });
    component.open(); fixture.detectChanges();
    const checkbox = fixture.nativeElement.querySelector('.consent-check input') as HTMLInputElement;
    checkbox.click(); fixture.detectChanges();
    expect(component.consented()).toBe(true);
    fixture.nativeElement.querySelector('.privacy-notice-link').click(); fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('.privacy-notice') as HTMLDialogElement;
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.privacy-notice-link').textContent).toBe('Yapay zekâ aydınlatma metnini okuyun');
    expect(fixture.nativeElement.querySelector('.consent-check').textContent.trim()).toBe('Seçtiğim fotoğrafın yapay zekâ ile işlenmesine açık rıza veriyorum.');
    const notice = Array.from(dialog.querySelectorAll('.consent-notice p')).map(p => p.textContent!.trim()).join(' ');
    expect(notice).toBe(TestBed.inject(I18n).text('ai.consentText'));
    expect(dialog.textContent).toContain('55 gün');
    expect(dialog.textContent).toContain('Türkiye dışında');
    expect(dialog.textContent).toContain('işletmeci silene kadar');
    expect(dialog.querySelector('button')!.textContent).toBe('Kapat');
    dialog.querySelector('button')!.click(); fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(component.consented()).toBe(true);
    expect(component.mode()).toBe('consent');
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  for (const testNotice of ['developer.simulateNotice', 'developer.replayNotice', 'developer.replayFallback']) {
    it(`keeps the existing ${testNotice} disclosure inside the privacy notice`, async () => {
      const { fixture, http, component } = await setup({ ...catalog,
        provider: testNotice === 'developer.replayFallback' ? 'gemini' : 'mock', test_notice: testNotice });
      component.open(); fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.consent-copy p')).toBeNull();
      fixture.nativeElement.querySelector('.privacy-notice-link').click(); fixture.detectChanges();
      const dialog = fixture.nativeElement.querySelector('.privacy-notice') as HTMLDialogElement;
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain(TestBed.inject(I18n).text(testNotice));
      expect(component.consented()).toBe(false);
      http.expectNone(request => request.method === 'POST');
      http.verify(); fixture.destroy();
    });
  }

  it('queues Coffee Cup Adventure through the existing consent and photo workflow', async () => {
    const { fixture, http, component } = await setup({ ...catalog, themes: [...catalog.themes,
      { id: 'coffee-adventure', names: { en: 'Coffee Cup Adventure', tr: 'Kahve Fincanı Macerası' },
        thumbnail: '/coffee-adventure.svg' },
    ] });
    TestBed.inject(I18n).select('tr');
    component.open(); component.consented.set(true); component.continue();
    component.themeId.set('coffee-adventure'); component.format.set('2:3');
    expect(component.canGenerate()).toBe(true);
    const pending = component.generate();
    const generation = http.expectOne(`${base}/ai`);
    expect(generation.request.body).toMatchObject({ asset_id: photo.id, theme_id: 'coffee-adventure',
      locale: 'tr', output_format: '2:3', consent: true, consent_provider: 'mock', consent_version: 'current-notice' });
    expect(generation.request.body.year).toBeUndefined();
    generation.flush({ id: 'coffee-job', kind: 'effect', state: 'queued', theme_id: 'coffee-adventure',
      provider: 'mock', messages: [], aspect_ratio: '2:3', deadline_at: new Date(Date.now() + 120000).toISOString() });
    await pending;
    expect(component.pending()).toBe(true);
    http.verify(); fixture.destroy();
  });

  it('sends the selected application language for Limited Edition packaging', async () => {
    const { fixture, http, component } = await setup();
    component.catalog.set({ ...catalog, themes: [{ id: 'limited-edition',
      names: { en: 'Limited Edition', tr: 'Sınırlı Üretim' }, thumbnail: '/limited-edition.svg' }] });
    TestBed.inject(I18n).select('tr');
    component.open(); component.consented.set(true); component.continue();
    component.themeId.set('limited-edition'); component.format.set('3:2');
    const pending = component.generate();
    const generation = http.expectOne(`${base}/ai`);
    expect(generation.request.body).toMatchObject({ theme_id: 'limited-edition', locale: 'tr', output_format: '3:2' });
    generation.flush({ id: 'collectible-job', kind: 'effect', state: 'queued', theme_id: 'limited-edition',
      provider: 'mock', messages: [], aspect_ratio: '3:2', deadline_at: new Date(Date.now() + 120000).toISOString() });
    await pending; fixture.destroy();
  });

  it('queues the selected photo with consent, uses a bounded wait and allows returning to Classic', async () => {
    const { fixture, http, component } = await setup();
    vi.useFakeTimers();
    component.open();
    component.consented.set(true);
    component.continue();
    component.format.set('2:3');
    component.themeId.set('scientist');
    const request = component.generate();
    const generation = http.expectOne(`${base}/ai`);
    expect(generation.request.body).toMatchObject({ asset_id: photo.id, theme_id: 'scientist',
      consent: true, consent_version: 'current-notice', output_format: '2:3' });
    expect(generation.request.body.request_id).toBeTruthy();
    const job: AIJob = { id: 'job-1', kind: 'effect', state: 'queued', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date(Date.now() + 5000).toISOString(), aspect_ratio: '2:3', messages: [] };
    generation.flush(job);
    await request;
    fixture.detectChanges();
    expect(component.pending()).toBe(true);
    expect(component.canGenerate()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Up to 120 seconds');
    component.classic();
    expect(component.mode()).toBe('classic');
    await vi.advanceTimersByTimeAsync(1000);
    http.expectOne(`${base}/ai/jobs/job-1`).flush({ ...job, state: 'completed' });
    await Promise.resolve(); await Promise.resolve();
    http.expectOne(`${base}/ai?asset_id=selected-photo`).flush({ ...catalog, remaining: 2, jobs: [{ ...job, state: 'completed' }] });
    await Promise.resolve(); await Promise.resolve();
    component.open();
    fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await Promise.resolve();
    fixture.detectChanges();
    expect(component.selected()?.id).toBe('job-1');
    expect(fixture.nativeElement.querySelector('.ai-panel .photo-stage img').getAttribute('src')).toBe(`${base}/ai/job-1/preview`);
    http.verify();
    fixture.destroy();
  });

  it('uses existing effect QR and print controls for a saved AI result', async () => {
    const job: AIJob = { id: 'saved-ai', kind: 'effect', state: 'completed', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [job], enabled: false, remaining: 0, reason: 'limit' });
    component.open(); component.consented.set(true); component.continue();
    fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable();
    fixture.detectChanges();
    const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('.ai-panel button') as NodeListOf<HTMLButtonElement>);
    const printButton = buttons().find(button => button.textContent?.trim() === 'Print')!;
    await vi.waitFor(() => { fixture.detectChanges(); expect(printButton.disabled).toBe(false); });
    printButton.click();
    const print = http.expectOne(`${base}/print-jobs`);
    expect(print.request.body).toEqual({ asset_id: 'saved-ai', kind: 'effect' });
    print.flush({ id: 'print', state: 'failed', detail: 'No printer' });
    await fixture.whenStable(); fixture.detectChanges();
    buttons().find(button => button.textContent?.includes('Download on phone'))!.click();
    http.expectOne(`${base}/phone-links/settings`).flush({ provider: 'local', available: true, test_uploads_allowed: true });
    await Promise.resolve();
    const qr = http.expectOne(`${base}/phone-links`);
    expect(qr.request.body).toEqual({ asset_id: 'saved-ai', kind: 'effect' });
    qr.flush({ url: 'http://192.168.1.2:8001/d/saved', qr_image: 'data:image/png;base64,aW1n', expires_at: new Date().toISOString() });
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.ai-panel a[download]').getAttribute('href')).toBe(`${base}/ai/saved-ai/download`);
    expect(component.canGenerate()).toBe(false);
    http.verify(); fixture.destroy();
  });

  it('requires fresh consent when a local demonstration changes to external Gemini', async () => {
    const { fixture, http, component } = await setup();
    component.open(); component.consented.set(true); component.continue();
    const refresh = component.refresh();
    http.expectOne(`${base}/ai?asset_id=selected-photo`).flush({ ...catalog, provider: 'gemini' });
    await refresh;
    fixture.detectChanges();
    expect(component.consented()).toBe(false);
    expect(component.mode()).toBe('consent');
    expect(fixture.nativeElement.textContent).toContain('55 days');
    expect(component.canGenerate()).toBe(false);
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  it('does not claim the original was never uploaded when reviewing consent with an existing job', async () => {
    const job: AIJob = { id: 'previous', kind: 'effect', state: 'completed', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [job] });
    component.open(); fixture.detectChanges();
    fixture.nativeElement.querySelector('.privacy-notice-link').click(); fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('.privacy-notice') as HTMLDialogElement;
    expect(dialog.textContent).toContain('No new photo is sent at this step.');
    expect(dialog.textContent).not.toContain('Your photo has not been sent to Google.');
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  it('stops an overdue wait, offers a status retry and keeps the original available', async () => {
    const job: AIJob = { id: 'overdue', kind: 'effect', state: 'processing', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date(Date.now() - 10_000).toISOString(), aspect_ratio: '3:2', messages: [] };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [job], remaining: 2 });
    component.open(); component.consented.set(true); component.continue();
    fixture.detectChanges();
    expect(component.timedOut()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('AI took too long');
    expect(fixture.nativeElement.textContent).toContain('Check AI availability');
    const retry = component.refresh();
    http.expectOne(`${base}/ai?asset_id=selected-photo`).flush({ ...catalog, remaining: 2, jobs: [{ ...job,
      state: 'failed', messages: [{ key: 'ai.status.timeout' }] }] });
    await retry;
    expect(component.canGenerate()).toBe(false);
    expect(component.canChooseTheme()).toBe(true);
    component.classic(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(false);
    http.verify(); fixture.destroy();
  });

  it('opens Classic from the choice without resetting its selections', async () => {
    const { fixture, http, component } = await setup();
    component.openClassic(); fixture.detectChanges();
    const studio = fixture.debugElement.query(By.directive(CreativeStudio)).componentInstance as CreativeStudio;
    const resetOriginal = vi.spyOn(studio, 'selectOriginal');
    // The studio remains mounted while both entry screens are displayed.
    const originalStudio = fixture.nativeElement.querySelector('app-creative-studio');
    component.choose(); fixture.detectChanges();
    expect(originalStudio.hidden).toBe(true);
    component.openClassic(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-creative-studio')).toBe(originalStudio);
    expect(originalStudio.hidden).toBe(false);
    expect(resetOriginal).not.toHaveBeenCalled();
    expect(component.mode()).toBe('classic');
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  it('keeps native consent unchecked, preserves it across language changes and does not upload on Continue', async () => {
    const { fixture, http, component } = await setup();
    component.open(); fixture.detectChanges();
    const checkbox = fixture.nativeElement.querySelector('input[type=checkbox]') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(fixture.nativeElement.querySelector('.consent-check').textContent.trim()).toBe('I consent to the AI processing of my selected photo.');
    expect(fixture.nativeElement.querySelector('.consent-actions .entry-primary').disabled).toBe(true);
    checkbox.checked = true; checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.consented()).toBe(true);
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(checkbox.checked).toBe(true);
    expect(fixture.nativeElement.querySelector('.consent-check').textContent.trim()).toBe('Seçtiğim fotoğrafın yapay zekâ ile işlenmesine açık rıza veriyorum.');
    (fixture.nativeElement.querySelector('.consent-actions .entry-primary') as HTMLButtonElement).click();
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.mode()).toBe('themes');
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  for (const [reason, remaining, daily, expected] of [
    ['noKey', 3, 100, 'no API key'], ['offline', 3, 100, 'internet connection'],
    ['limit', 0, 100, "session's"], ['limit', 3, 0, "Today's"],
  ] as const) {
    it(`explains ${reason}/${remaining}/${daily} while retaining photography and Classic`, async () => {
      const { fixture, http, component } = await setup({ ...catalog, enabled: false, reason, remaining, daily_remaining: daily });
      expect(fixture.nativeElement.querySelector('.ai-choice-action').disabled).toBe(true);
      expect(fixture.nativeElement.querySelectorAll('.example-portraits img')).toHaveLength(3);
      expect(fixture.nativeElement.textContent).toContain(expected);
      expect(fixture.nativeElement.querySelector('.classic-choice-action').disabled).toBe(false);
      component.openClassic(); fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(false);
      http.expectNone(request => request.method === 'POST');
      http.verify(); fixture.destroy();
    });
  }

  it('distinguishes an initial connection failure from a missing key', async () => {
    const { fixture, http, component } = await setup(null);
    expect(component.unavailableKey()).toBe('ai.entry.checkFailed');
    expect(fixture.nativeElement.textContent).toContain("couldn't check AI availability");
    expect(fixture.nativeElement.textContent).not.toContain('no API key');
    http.verify(); fixture.destroy();
  });

  it('keeps the choice visible after a provider change and rejects a retired theme', async () => {
    const { fixture, http, component } = await setup();
    component.themeId.set('scientist');
    component.consented.set(true);
    const refresh = component.refresh();
    http.expectOne(`${base}/ai?asset_id=selected-photo`).flush({ ...catalog, provider: 'gemini', themes: [
      { id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' }, thumbnail: '/local-theme.svg' },
    ] });
    await refresh; fixture.detectChanges();
    expect(component.mode()).toBe('choice');
    expect(component.consented()).toBe(false);
    expect(component.themeId()).toBe('');
    component.themeId.set('scientist'); component.consented.set(true);
    expect(component.canGenerate()).toBe(false);
    http.expectNone(request => request.method === 'POST');
    http.verify(); fixture.destroy();
  });

  it('makes Generate again open only Lookbook and preserves the selected result and allowance on return', async () => {
    const job: AIJob = { id: 'saved-gallery', kind: 'effect', state: 'completed', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [job], remaining: 2 });
    component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.showLookbook()).toBe(false);
    expect(fixture.nativeElement.querySelector('.ai-panel .ai-themes')).toBeNull();
    // The existing print-copy selector is valid; obsolete theme selectors are not.
    expect(Array.from(fixture.nativeElement.querySelectorAll('.ai-panel select') as NodeListOf<HTMLSelectElement>).filter(select => !select.closest('app-photo-print'))).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('#ai-themes-title')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Explore theme gallery');
    const regenerate = Array.from(fixture.nativeElement.querySelectorAll('.ai-panel button') as NodeListOf<HTMLButtonElement>).find(button => button.textContent?.includes('Create another AI photo'))!;
    await vi.waitFor(() => { fixture.detectChanges(); expect(regenerate.disabled).toBe(false); });
    regenerate.click(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    expect(component.showLookbook()).toBe(true);
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-ai-lookbook')).not.toBeNull(); });
    expect(component.selectedId()).toBe(job.id);
    expect(component.jobs()).toEqual([job]);
    expect(component.catalog()?.remaining).toBe(2);
    http.expectNone(request => request.method === 'POST');
    fixture.nativeElement.querySelector('.saved-action').click(); fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.showLookbook()).toBe(false);
    expect(fixture.nativeElement.querySelector('.ai-panel .photo-stage img').getAttribute('src')).toBe(`${base}/ai/${job.id}/preview`);
    http.expectNone(request => request.method === 'POST'); http.verify(); fixture.destroy();
  });

  it('submits a regeneration only from Lookbook Create, using the newly chosen theme and format', async () => {
    const saved: AIJob = { id: 'saved-before-regeneration', kind: 'effect', state: 'completed', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [saved], remaining: 2, themes: [...catalog.themes,
      { id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' }, thumbnail: '/astronaut.svg' },
    ] });
    component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(component.canChooseTheme()).toBe(true); });
    component.openLookbook(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('app-ai-lookbook')).not.toBeNull(); });
    fixture.nativeElement.querySelector('.theme-card[aria-label="Astronaut"]').click(); fixture.detectChanges();
    const format = fixture.nativeElement.querySelector('app-ai-lookbook select') as HTMLSelectElement;
    format.value = '2:3'; format.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect(component.catalog()?.remaining).toBe(2);
    http.expectNone(request => request.method === 'POST');
    fixture.nativeElement.querySelector('.create-action').click();
    const generation = http.expectOne(`${base}/ai`);
    expect(generation.request.body).toMatchObject({ asset_id: photo.id, theme_id: 'astronaut',
      output_format: '2:3', consent: true, consent_version: catalog.consent_version });
    generation.flush({ ...saved, id: 'new-regeneration', state: 'queued', theme_id: 'astronaut', aspect_ratio: '2:3',
      deadline_at: new Date(Date.now() + 120_000).toISOString() });
    await vi.waitFor(() => expect(component.sending()).toBe(false));
    expect(component.catalog()?.remaining).toBe(1);
    expect(component.jobs().map(job => job.id)).toEqual([saved.id, 'new-regeneration']);
    expect(component.selectedId()).toBe(saved.id);
    expect(component.presentationJob()?.id).toBe('new-regeneration');
    http.verify(); fixture.destroy();
  });

  for (const [remaining, daily] of [[0, 100], [2, 0]]) {
    it(`keeps regeneration blocked at session/day allowance ${remaining}/${daily} without hiding saved results`, async () => {
      const saved: AIJob = { id: 'saved-capped', kind: 'effect', state: 'completed', theme_id: 'scientist', provider: 'mock',
        deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
      const { fixture, http, component } = await setup({ ...catalog, jobs: [saved], remaining, daily_remaining: daily, enabled: false, reason: 'limit' });
      component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
      http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
      await fixture.whenStable(); fixture.detectChanges();
      const regenerate = Array.from(fixture.nativeElement.querySelectorAll('.ai-panel button') as NodeListOf<HTMLButtonElement>).find(button => button.textContent?.includes('Create another AI photo'))!;
      expect(regenerate.disabled).toBe(true); regenerate.click(); component.openLookbook(); fixture.detectChanges();
      expect(component.showLookbook()).toBe(false);
      expect(fixture.nativeElement.querySelector('.ai-panel .photo-stage img').getAttribute('src')).toBe(`${base}/ai/${saved.id}/preview`);
      expect(fixture.nativeElement.querySelector('.ai-panel a[download]')).not.toBeNull();
      http.expectNone(request => request.method === 'POST'); http.verify(); fixture.destroy();
    });
  }

  it('presents numbered photo thumbnails, marks one selection and delivers the chosen saved version', async () => {
    const first: AIJob = { id: 'first-gallery-photo', kind: 'effect', state: 'completed', theme_id: 'scientist', provider: 'mock',
      deadline_at: new Date().toISOString(), aspect_ratio: '3:2', messages: [] };
    const second = { ...first, id: 'second-gallery-photo', theme_id: 'astronaut' };
    const { fixture, http, component } = await setup({ ...catalog, jobs: [first, second], remaining: 1, themes: [...catalog.themes,
      { id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' }, thumbnail: '/astronaut.svg' },
    ] });
    component.open(); component.consented.set(true); component.continue(); fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll('.saved-photo') as NodeListOf<HTMLButtonElement>;
    expect(cards).toHaveLength(2);
    expect(cards[0].getAttribute('aria-label')).toBe('Photo 1 · Scientist');
    expect(cards[1].getAttribute('aria-pressed')).toBe('true');
    expect(fixture.nativeElement.querySelectorAll('.version-selected')).toHaveLength(1);
    expect(cards[0].querySelector('img')!.getAttribute('src')).toBe(`${base}/ai/${first.id}/preview`);
    expect(fixture.nativeElement.textContent).toContain('Tap a photo to view it.');
    await vi.waitFor(() => { fixture.detectChanges(); expect(cards[0].disabled).toBe(false); });
    cards[0].click(); fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.selectedNumber()).toBe(1);
    expect(cards[0].getAttribute('aria-pressed')).toBe('true');
    expect(fixture.nativeElement.querySelector('.ai-panel a[download]').getAttribute('href')).toBe(`${base}/ai/${first.id}/download`);
    cards[0].querySelector('img')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(cards[0].querySelector('img')).toBeNull();
    expect(cards[0].textContent).toContain('Photo 1');
    fixture.componentRef.setInput('sessionBusy', true); fixture.detectChanges();
    cards[1].click(); expect(component.selectedId()).toBe(first.id);
    http.expectNone(request => request.method === 'POST'); http.verify(); fixture.destroy();
  });
});
