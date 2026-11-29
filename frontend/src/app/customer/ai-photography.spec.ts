import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AICatalog, AIJob } from '../shared/api';
import { I18n } from '../shared/i18n';
import { AIPhotography } from './ai-photography';

const base = '/api/sessions/current/photos';
const photo = { id: 'selected-photo', width: 6000, height: 4000, byte_size: 100 };
const catalog: AICatalog = {
  enabled: true, reason: 'mock', provider: 'mock', remaining: 3, daily_remaining: 100,
  consent_version: 'current-notice', timeout_seconds: 120, jobs: [],
  themes: [{ id: 'scientist', names: { en: 'Scientist', tr: 'Bilim insanı' }, thumbnail: '/local-theme.svg' }],
};

async function setup(value = catalog) {
  TestBed.configureTestingModule({ providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(AIPhotography);
  fixture.componentRef.setInput('photo', photo);
  TestBed.inject(I18n).select('en');
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne(`${base}/ai?asset_id=selected-photo`).flush(value);
  http.expectOne(`${base}/creative?asset_id=selected-photo`).flush([]);
  http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, http, component: fixture.componentInstance };
}

describe('AI photography additional path', () => {
  afterEach(() => vi.useRealTimers());

  it('keeps Classic available and sends nothing before affirmative consent', async () => {
    const { fixture, http, component } = await setup();
    expect(component.mode()).toBe('classic');
    expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(false);
    component.open();
    fixture.detectChanges();
    expect(component.mode()).toBe('consent');
    expect(fixture.nativeElement.textContent).toContain('nothing leaves this booth');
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
    expect(fixture.nativeElement.textContent).toContain('55 days');
    expect(fixture.nativeElement.textContent).toContain("Google's Gemini");
    component.consented.set(true);
    component.continue();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Scientist');
    TestBed.inject(I18n).select('tr');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Bilim insanı');
    expect(component.themeId()).toBe('scientist');
    http.expectNone(request => request.method === 'POST');
    http.verify();
    fixture.destroy();
  });

  it('queues the selected photo with consent, uses a bounded wait and allows returning to Classic', async () => {
    const { fixture, http, component } = await setup();
    vi.useFakeTimers();
    component.open();
    component.consented.set(true);
    component.continue();
    component.format.set('2:3');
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
    expect(component.canGenerate()).toBe(true);
    component.classic(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(false);
    http.verify(); fixture.destroy();
  });
});
