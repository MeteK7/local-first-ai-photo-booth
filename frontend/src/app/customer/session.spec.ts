import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { I18n } from '../shared/i18n';
import { SessionPage } from './session';
import { AIPhotography } from './ai-photography';

describe('Session page', () => {
  it('returns from the Lookbook footer to experiences without ending the session or submitting a generation', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SessionPage), http = TestBed.inject(HttpTestingController);
    TestBed.inject(I18n).select('en'); fixture.detectChanges();
    http.expectOne('/api/sessions/current').flush({ id: 'session', state: 'active', experience: 'single' });
    await Promise.resolve();
    http.expectOne('/api/sessions/current/photos/latest').flush({ id: 'photo', width: 3000, height: 2000 });
    await Promise.resolve(); fixture.detectChanges();
    http.expectOne('/api/sessions/current/photos/creative?asset_id=photo').flush([]);
    http.expectOne('/api/sessions/current/photos/ai?asset_id=photo').flush({ enabled: true, reason: 'mock', provider: 'mock',
      themes: [{ id: 'astronaut', names: { en: 'Astronaut', tr: 'Astronot' }, thumbnail: '/example.svg' }], jobs: [],
      remaining: 3, daily_remaining: 100, consent_version: 'test', timeout_seconds: 120 });
    http.expectOne(request => request.url.endsWith('/print-jobs')).flush(null);
    await fixture.whenStable(); fixture.detectChanges();
    const photography = fixture.debugElement.query(By.directive(AIPhotography)).componentInstance as AIPhotography;
    await vi.waitFor(() => { fixture.detectChanges(); expect(photography.locked()).toBe(false); });
    photography.consented.set(true); photography.continue();
    await fixture.whenStable(); fixture.detectChanges();
    const back = fixture.nativeElement.querySelector('.session-end .session-experiences') as HTMLButtonElement;
    expect(back.textContent).toContain('Back to experiences');
    fixture.componentInstance.busy.set(true); fixture.detectChanges();
    expect(back.disabled).toBe(true); back.click(); expect(photography.mode()).toBe('themes');
    fixture.componentInstance.busy.set(false); fixture.detectChanges(); back.click(); fixture.detectChanges();
    expect(photography.mode()).toBe('choice');
    expect(fixture.nativeElement.querySelector('.session-experiences')).toBeNull();
    expect(fixture.componentInstance.active()?.id).toBe('session');
    expect(fixture.componentInstance.photo()?.id).toBe('photo');
    http.expectNone(request => request.method === 'POST'); http.verify(); fixture.destroy();
  });

  it('keeps capture disabled when the unavailable state comes from the API', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SessionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const date = '2026-11-17T00:00:00Z';
    http.expectOne('/api/sessions/current').flush({
      id: 'test-session', state: 'active', experience: 'single', started_at: date, expires_at: date, ended_at: null,
    });
    await Promise.resolve();
    http.expectOne('/api/sessions/current/photos/latest').flush(null);
    await Promise.resolve();
    http.expectOne('/api/camera/status').flush({ state: 'unavailable', live_view: false, capture: false });
    await fixture.whenStable();
    fixture.detectChanges();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>);
    expect(buttons.find(button => button.textContent?.includes('Take photo'))?.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Camera unavailable');
    http.verify();
    fixture.destroy();
  });

  it('shows the session’s saved photo and download action after a reload', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SessionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const date = '2026-11-18T00:00:00Z';
    http.expectOne('/api/sessions/current').flush({
      id: 'test-session', state: 'active', experience: 'single', started_at: date, expires_at: date, ended_at: null,
    });
    await Promise.resolve();
    http.expectOne('/api/sessions/current/photos/latest').flush({
      id: 'saved-photo', captured_at: date, byte_size: 200, width: 6000, height: 4000,
    });
    await Promise.resolve();
    fixture.detectChanges();
    http.expectOne('/api/sessions/current/photos/creative?asset_id=saved-photo').flush([]);
    http.expectOne('/api/sessions/current/photos/ai?asset_id=saved-photo').flush({
      enabled: false, reason: 'noKey', provider: 'mock', themes: [], jobs: [], remaining: 3, daily_remaining: 100,
      consent_version: 'test', timeout_seconds: 120,
    });
    http.expectOne(request => request.url.endsWith('/print-jobs') && request.method === 'GET').flush(null);
    await fixture.whenStable();
    fixture.detectChanges();
    const image = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    const download = fixture.nativeElement.querySelector('a[download]') as HTMLAnchorElement;
    expect(fixture.nativeElement.textContent).toContain('no API key is configured');
    const aiButton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.classList.contains('ai-choice-action'))!;
    expect(aiButton.disabled).toBe(true);
    expect(image.getAttribute('src')).toBe('/api/sessions/current/photos/saved-photo/preview');
    expect(download.getAttribute('href')).toBe('/api/sessions/current/photos/saved-photo/download');
    const classicChoice = fixture.nativeElement.querySelector('.classic-choice-action') as HTMLButtonElement;
    await vi.waitFor(() => { fixture.detectChanges(); expect(classicChoice.disabled).toBe(false); });
    classicChoice.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-creative-studio').hidden).toBe(false);
    const phoneButton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Download on phone'))!;
    phoneButton.click();
    http.expectOne('/api/sessions/current/photos/phone-links/settings').flush({ provider: 'local', available: true, test_uploads_allowed: true });
    await Promise.resolve();
    const phoneLink = http.expectOne('/api/sessions/current/photos/phone-links');
    expect(phoneLink.request.method).toBe('POST');
    expect(phoneLink.request.body).toEqual({ asset_id: 'saved-photo', kind: 'original' });
    const qr = 'data:image/png;base64,aW1hZ2U=';
    phoneLink.flush({ url: 'http://192.168.42.7:8001/d/test', qr_image: qr, expires_at: date });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.phone-download img').getAttribute('src')).toBe(qr);
    const printButton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.trim() === 'Print')!;
    printButton.click();
    const printReq = http.expectOne('/api/sessions/current/photos/print-jobs');
    expect(printReq.request.method).toBe('POST');
    expect(printReq.request.body).toEqual({ asset_id: 'saved-photo', kind: 'original' });
    printReq.flush({ id: 'print-job', state: 'failed', detail: 'The printer is offline. Check its power and connection, then try again.' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('The printer is offline.');
    expect(fixture.nativeElement.textContent).toContain('Retry print');
    const i18n = TestBed.inject(I18n);
    try {
      i18n.select('tr');
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Yazıcı çevrimdışı.');
      expect(fixture.nativeElement.textContent).toContain('Baskıyı yeniden dene');
      expect(fixture.nativeElement.querySelector('.phone-download img').getAttribute('src')).toBe(qr);
    } finally {
      i18n.select('en');
    }
    http.verify();
    fixture.destroy();
  });

  it('restores the next photo number in an interrupted filmstrip', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SessionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const date = '2026-11-18T00:00:00Z';
    http.expectOne('/api/sessions/current').flush({
      id: 'test-session', state: 'active', experience: 'filmstrip', started_at: date, expires_at: date, ended_at: null,
    });
    await Promise.resolve();
    http.expectOne('/api/sessions/current/photos/filmstrip').flush({ captured: 4, required: 6, result: null });
    await Promise.resolve();
    http.expectOne('/api/camera/status').flush({ state: 'unavailable', live_view: false, capture: false });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Photo 5 of 6');
    expect(fixture.nativeElement.textContent).toContain('Continue capture');
    http.verify();
    fixture.destroy();
  });

  it('restores the cue for the next unsaved Motion Study frame', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SessionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const date = '2026-11-19T00:00:00Z';
    http.expectOne('/api/sessions/current').flush({
      id: 'test-session', state: 'active', experience: 'filmstrip', started_at: date, expires_at: date, ended_at: null,
      multi_photo_plan: { experience: 'motion-study', version: 1, count: 4 },
      studio_directions: {
        title: 'Motion Study', introduction: 'Hold each pose until the shutter.', first_countdown: 10, next_countdown: 2,
        prompts: ['Set your starting pose.', 'Begin the move.', 'Reach the widest part of the move.', 'Hold your final pose.'],
      },
    });
    await Promise.resolve();
    http.expectOne('/api/sessions/current/photos/filmstrip').flush({ captured: 2, required: 4, result: null });
    await Promise.resolve();
    http.expectOne('/api/camera/status').flush({ state: 'unavailable', live_view: false, capture: false });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Multi-Photo Studio · Motion Study');
    expect(fixture.nativeElement.textContent).toContain('Photo 3 of 4');
    expect(fixture.nativeElement.textContent).toContain('Reach the widest part of the move.');
    http.verify();
    fixture.destroy();
  });

  it('labels and explains a saved Time Sculpture pose sequence', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(SessionPage);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const date = '2026-11-19T00:00:00Z';
    http.expectOne('/api/sessions/current').flush({
      id: 'test-session', state: 'active', experience: 'filmstrip', started_at: date, expires_at: date, ended_at: null,
      multi_photo_plan: { experience: 'time-sculpture', version: 1, count: 4 },
      studio_directions: { title: 'Time Sculpture', prompts: [], manual_advance: true },
    });
    await Promise.resolve();
    http.expectOne('/api/sessions/current/photos/filmstrip').flush({
      captured: 4, required: 4, result: {
        id: 'poses', width: 1800, height: 1200, byte_size: 200,
        fallback_reason: 'A pose or shadow crossed the marked area. Keep each pose and its shadow inside one area.',
      },
    });
    await Promise.resolve();
    fixture.detectChanges();
    http.expectOne(request => request.url.endsWith('/print-jobs') && request.method === 'GET').flush(null);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h2').textContent).toBe('Your pose sequence');
    expect(fixture.nativeElement.textContent).toContain('A pose or shadow crossed the marked area.');
    expect(fixture.nativeElement.querySelector('img').getAttribute('alt')).toBe('Your three source poses');
    http.verify();
    fixture.destroy();
  });
});
