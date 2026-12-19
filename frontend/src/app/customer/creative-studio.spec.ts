import { mockModalDialogs } from '../../testing/modal-dialog';
mockModalDialogs();
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { I18n } from '../shared/i18n';
import { Api, PreparedTreatment } from '../shared/api';
import { CreativePreviewCache } from './creative-preview-cache';
import { CreativeStudio } from './creative-studio';

const photos = '/api/sessions/current/photos';
const catalog = [
  { id: 'portrait-atlas', name: 'Portrait Atlas', description: 'Editorial detail crops.', result: null },
  { id: 'parallel-portrait', name: 'Parallel Portrait', description: 'Paired portrait.', result: null },
  { id: 'film-frame', name: 'The Film Frame', description: 'Film grain and a matte.', result: null },
  { id: 'classic-filter', name: 'Classic Filter', description: 'Warm highlights.', result: null },
  { id: 'hazar-station-portrait', name: 'Station · Portrait', description: '', category: 'frame', result: null },
  { id: 'hazar-station-landscape', name: 'Station · Landscape', description: '', category: 'frame', result: null },
  { id: 'hazar-travel-portrait', name: 'Safe Travels · Portrait', description: '', category: 'frame', result: null },
  { id: 'hazar-travel-landscape', name: 'Safe Travels · Landscape', description: '', category: 'frame', result: null },
  { id: 'hazar-roadside-landscape', name: 'Roadside · Landscape', description: '', category: 'frame', result: null },
  { id: 'new-year-golden-midnight-portrait', name: 'Golden Midnight · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-ornate-2027-portrait', name: 'Ornate 2027 · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-pine-cones-portrait', name: 'Festive Pine Cones · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-fireworks-portrait', name: 'Fireworks Celebration · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-colorful-2027-portrait', name: 'Colorful 2027 · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-new-horizons-portrait', name: 'New Horizons · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-sunrise-journey-portrait', name: 'Sunrise Journey · Portrait', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-winter-garland-landscape', name: 'Winter Garland · Landscape', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-winter-drive-blue-landscape', name: 'Winter Drive · Blue Car', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-winter-drive-red-landscape', name: 'Winter Drive · Red Car', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-bright-blue-landscape', name: 'Bright Blue · 2027', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-vibrant-2027-landscape', name: 'Vibrant Celebration · 2027', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-cozy-winter-landscape', name: 'Cozy Winter · 2027', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-midnight-party-landscape', name: 'Midnight Party · 2027', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-pastel-party-landscape', name: 'Pastel Party · 2027', description: '', category: 'new-year-frame', result: null },
  { id: 'new-year-colorful-2027-landscape', name: 'Colorful 2027 · Landscape', description: '', category: 'new-year-frame', result: null },
].map(item => ({
  ...item,
  ...(item.category ? {
    preview: photos + '/creative/frames/' + item.id + '/preview?version=1',
    preview_width: item.id.endsWith('-portrait') ? 240 : 360,
    preview_height: item.id.endsWith('-portrait') ? 360 : 240,
  } : {}),
}));

async function setUp(prepared: PreparedTreatment[] | Promise<PreparedTreatment[]> = []) {
  TestBed.configureTestingModule({ providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting()] });
  const prepare = vi.spyOn(TestBed.inject(Api), 'prepareTreatments').mockImplementation(() => Promise.resolve(prepared));
  const fixture = TestBed.createComponent(CreativeStudio);
  fixture.componentRef.setInput('photo', { id: 'source', width: 60, height: 40, byte_size: 100 });
  const http = TestBed.inject(HttpTestingController);
  const element = fixture.nativeElement as HTMLElement;
  const button = (label: string) => Array.from(element.querySelectorAll('button'))
    .find(item => item.getAttribute('aria-label') === label || item.textContent.trim() === label)!;
  fixture.detectChanges();
  http.expectOne(photos + '/creative?asset_id=source').flush(catalog);
  http.expectOne(photos + '/print-jobs?asset_id=source&kind=original').flush(null);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(button('Original').disabled).toBe(false);
  });
  const completeTreatment = async (treatment: string, id: string) => {
    const request = http.expectOne(photos + '/creative');
    expect(request.request.body).toMatchObject({ asset_id: 'source', treatment });
    request.flush({ id, kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectOne(photos + '/print-jobs?asset_id=' + id + '&kind=creative').flush(null);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button('Original').disabled).toBe(false);
    });
  };
  return { fixture, http, element, button, completeTreatment, prepare };
}

describe('Creative Studio', () => {
  it('keeps the single-photo Mixed catalog collapsed and offers both Paint layouts in English and Turkish', async () => {
    const { fixture, http, element, button, completeTreatment } = await setUp();
    fixture.componentInstance.treatments.update(items=>[...items,...['landscape','portrait'].map(shape=>({
      id:'mixed-paint-'+shape,name:'Paint',description:'',category:'mixed-frame' as const,result:null,
      preview:'/paint-'+shape+'.jpg',preview_width:shape==='portrait'?240:360,preview_height:shape==='portrait'?360:240,
    }))]);
    fixture.detectChanges();
    expect(element.querySelector('#studio-mixed-options')?.hasAttribute('hidden')).toBe(true);
    button('Mixed').click();fixture.detectChanges();
    expect(element.querySelectorAll('#studio-mixed-options .studio-frame-template')).toHaveLength(2);
    await completeTreatment('mixed-paint-portrait','paint-portrait');
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos+'/creative/paint-portrait/preview');
    TestBed.inject(I18n).select('tr');fixture.detectChanges();
    expect(button('Karma')).toBeDefined();
    expect(button('Klasik Paint · Yatay')).toBeDefined();
    TestBed.inject(I18n).select('en');fixture.detectChanges();
    button('Classic Paint · Landscape').click();
    await completeTreatment('mixed-paint-landscape','paint-landscape');
    expect(element.querySelector('a[download]')?.getAttribute('href')).toBe(photos+'/creative/paint-landscape/download');
    TestBed.inject(I18n).select('en');http.verify();fixture.destroy();
  });

  it('shows all four single-shot birthday frames and delivers the selected creative result', async () => {
    const { fixture, http, element, button, completeTreatment, prepare } = await setUp();
    fixture.componentInstance.treatments.update(items => [...items, ...['cake', 'colorful', 'burgundy', 'collage'].map(id => ({
      id: 'birthday-' + id, name: id, description: '', category: 'birthday-frame' as const, result: null,
      preview: '/birthday-' + id + '.jpg', preview_width: ['burgundy','collage'].includes(id) ? 270 : 360,
      preview_height: ['burgundy','collage'].includes(id) ? 360 : 240,
    }))]);
    fixture.detectChanges();
    button('Happy Birthday').click(); fixture.detectChanges();
    expect(element.querySelectorAll('#studio-birthday-options .studio-frame-template')).toHaveLength(4);
    expect(prepare).not.toHaveBeenCalledWith(expect.anything(), 'birthday-frame');
    button('Burgundy Birthday').click(); fixture.detectChanges();
    expect(element.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    fixture.componentInstance.applyBirthdayName('İpek');

    await completeTreatment('birthday-burgundy', 'birthday-result');
    expect(fixture.componentInstance.treatments().find(t=>t.id==='birthday-burgundy')?.personalized_name).toBe('İpek');
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/birthday-result/preview');
    expect(element.querySelector('a[download]')?.getAttribute('href')).toBe(photos + '/creative/birthday-result/download');
    const refreshing = fixture.componentInstance.refresh();
    http.expectOne(photos + '/creative?asset_id=source').flush([{
      id:'birthday-burgundy', name:'Burgundy Birthday', description:'',category:'birthday-frame',personalized_name:'Other',
      result:{id:'other-name',kind:'creative',state:'completed',detail:''},
      variants:[{personalized_name:'İpek',result:{id:'birthday-result',kind:'creative',state:'completed',detail:''}}],
    }]);
    await refreshing; fixture.detectChanges();
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/birthday-result/preview');

    http.verify(); fixture.destroy();
  });

  it('keeps a completed selection when an older background preparation response arrives', async () => {
    let finish!: (results: PreparedTreatment[]) => void;
    const pending = new Promise<PreparedTreatment[]>(resolve => { finish = resolve; });
    const { fixture, http, element, button, completeTreatment } = await setUp(pending);
    button('The Film Frame').click();
    await completeTreatment('film-frame', 'film');
    finish([
      { treatment: 'film-frame', result: { id: 'film', kind: 'creative', state: 'queued', detail: 'Waiting' } },
      { treatment: 'portrait-atlas', result: { id: 'atlas', kind: 'creative', state: 'queued', detail: 'Waiting' } },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/film/preview');
    expect(fixture.componentInstance.treatments().find(item => item.id === 'film-frame')?.result?.state).toBe('completed');
    expect(fixture.componentInstance.treatments().find(item => item.id === 'portrait-atlas')?.result?.state).toBe('queued');
    http.verify();
    fixture.destroy();
  });

  it('prepares the main filters without changing the selected original and prioritizes a queued choice', async () => {
    const queued = { id: 'atlas', kind: 'creative' as const, state: 'queued' as const, detail: 'Waiting to prepare your photo.' };
    const { fixture, http, element, button, prepare } = await setUp([{ treatment: 'portrait-atlas', result: queued }]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(prepare).toHaveBeenCalledWith(fixture.componentInstance.photo(), 'treatment');
    expect(button('Original').getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/source/preview');
    button('Portrait Atlas').click();
    const priority = http.expectOne(photos + '/creative');
    expect(priority.request.body).toMatchObject({ treatment: 'portrait-atlas' });
    priority.flush(queued);
    await fixture.whenStable();
    http.verify();
    fixture.destroy();
  });

  it('uses a decoded in-memory preview on the first selection while retaining server download and delivery IDs', async () => {
    const ready = { id: 'atlas', kind: 'creative' as const, state: 'completed' as const, detail: 'Your treatment is ready.' };
    const { fixture, http, element, button } = await setUp([{ treatment: 'portrait-atlas', result: ready }]);
    await fixture.whenStable();
    const previews = fixture.debugElement.injector.get(CreativePreviewCache);
    previews.urls.set(new Map([['creative:atlas', 'blob:prepared-atlas']]));
    button('Portrait Atlas').click();
    fixture.detectChanges();
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe('blob:prepared-atlas');
    expect(element.querySelector('a[download]')?.getAttribute('href')).toBe(photos + '/creative/atlas/download');
    http.expectNone(request => request.method === 'POST');
    http.expectOne(photos + '/print-jobs?asset_id=atlas&kind=creative').flush(null);
    await fixture.whenStable();
    http.verify();
    fixture.destroy();
  });

  it('selects the first Hazar frame when opening the collection and keeps the chosen frame when closing it', async () => {
    const { fixture, http, element, button, completeTreatment } = await setUp();
    const toggle = button('Hazar Frames');
    const frames = element.querySelector<HTMLElement>('#studio-hazar-options')!;
    expect(toggle.parentElement).toBe(button('Portrait Atlas').parentElement);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(frames.hidden).toBe(true);
    expect(element.querySelectorAll('.studio-frame-preview img').length).toBe(0);
    toggle.click();
    fixture.detectChanges();
    expect(TestBed.inject(Api).prepareTreatments).toHaveBeenCalledWith(fixture.componentInstance.photo(), 'frame');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(frames.hidden).toBe(false);
    expect(Array.from(frames.querySelectorAll('button'), item => item.textContent.trim())).toEqual([
      'Station · Portrait', 'Safe Travels · Portrait', 'Station · Landscape', 'Safe Travels · Landscape',
      'Roadside · Landscape',
    ]);
    const thumbnails = Array.from(frames.querySelectorAll<HTMLImageElement>('.studio-frame-preview img'));
    expect(thumbnails.length).toBe(5);
    expect(thumbnails.map(image => image.getAttribute('src'))).toEqual([
      'hazar-station-portrait', 'hazar-travel-portrait', 'hazar-station-landscape',
      'hazar-travel-landscape', 'hazar-roadside-landscape',
    ].map(id => photos + '/creative/frames/' + id + '/preview?version=1'));
    expect(thumbnails.map(image => Number(image.width) > Number(image.height))).toEqual([false, false, true, true, true]);
    expect(button('Original').getAttribute('aria-pressed')).toBe('false');
    expect(button('Station · Portrait').getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('.photo-stage img')).toBeNull();
    await completeTreatment('hazar-station-portrait', 'station');
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/station/preview');
    button('Roadside · Landscape').click();
    const request = http.expectOne(photos + '/creative');
    expect(request.request.body).toMatchObject({ asset_id: 'source', treatment: 'hazar-roadside-landscape' });
    request.flush({ id: 'roadside', kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectOne(photos + '/print-jobs?asset_id=roadside&kind=creative').flush(null);
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/roadside/preview');
    expect(button('Roadside · Landscape').getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(toggle.disabled).toBe(false);
    });
    toggle.click();
    fixture.detectChanges();
    expect(frames.hidden).toBe(true);
    expect(element.querySelectorAll('.studio-frame-preview img').length).toBe(0);
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/roadside/preview');
    toggle.click();
    fixture.detectChanges();
    expect(frames.hidden).toBe(false);
    expect(button('Roadside · Landscape').getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/roadside/preview');
    http.expectNone(request => request.method === 'POST');
    http.verify();
    fixture.destroy();
  });

  it.each([
    ['The Film Frame', 'film-frame', 'completed'],
    ['The Film Frame', 'film-frame', 'in-flight'],
    ['Hazar Frames', 'hazar-station-portrait', 'completed'],
  ])('replaces %s with New Year frames (%s, %s)', async (source, treatment, state) => {
    const { fixture, http, element, button, completeTreatment } = await setUp();
    button(source).click();
    if (state === 'completed') await completeTreatment(treatment, 'previous');
    const pending = state === 'in-flight' ? http.expectOne(photos + '/creative') : undefined;
    fixture.detectChanges();
    if (state === 'completed') {
      expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/previous/preview');
    }

    const newYear = button('New Year Frames');
    newYear.click();
    fixture.detectChanges();
    const render = http.expectOne(photos + '/creative');
    expect(render.request.body).toMatchObject({ asset_id: 'source', treatment: 'new-year-golden-midnight-portrait' });
    expect(fixture.componentInstance.selected()).toBe('new-year-golden-midnight-portrait');
    expect(newYear.classList.contains('studio-frame-active')).toBe(true);
    expect(button('The Film Frame').getAttribute('aria-pressed')).toBe('false');
    expect(button('Hazar Frames').getAttribute('aria-expanded')).toBe('false');
    expect(element.querySelector('.studio-caption h3')?.textContent?.trim()).toBe('Golden Midnight · Portrait');
    expect(element.querySelector('.photo-stage img')).toBeNull();
    expect(element.querySelector('.result-actions')).toBeNull();
    expect(element.textContent).toContain('Preparing your photo');

    render.flush({ id: 'new-year', kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    // A late result from the old effect must not take over the newly selected frame.
    pending?.flush({ id: 'previous', kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectOne(photos + '/print-jobs?asset_id=new-year&kind=creative').flush(null);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(newYear.disabled).toBe(false);
    });
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/new-year/preview');
    expect(element.querySelector('a[download]')?.getAttribute('href')).toBe(photos + '/creative/new-year/download');
    newYear.click();
    fixture.detectChanges();
    expect(newYear.getAttribute('aria-expanded')).toBe('false');
    newYear.click();
    fixture.detectChanges();
    expect(newYear.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.componentInstance.selected()).toBe('new-year-golden-midnight-portrait');
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/new-year/preview');
    http.expectNone(request => request.method === 'POST');
    http.verify();
    fixture.destroy();
  });

  it('uses the latest selection for preview, download, phone QR and printing', async () => {
    const { fixture, http, element, button } = await setUp();
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/source/preview');
    button('The Film Frame').click();
    const film = http.expectOne(photos + '/creative');
    expect(film.request.body).toEqual({ asset_id: 'source', treatment: 'film-frame', locale: 'en' });
    fixture.detectChanges();
    expect(element.textContent).toContain('Preparing your photo');
    expect(element.querySelector('a[download]')).toBeNull();

    button('Parallel Portrait').click();
    const parallel = http.expectOne(photos + '/creative');
    expect(parallel.request.body).toEqual({ asset_id: 'source', treatment: 'parallel-portrait', locale: 'en' });
    parallel.flush({ id: 'parallel', kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    film.flush({ id: 'film', kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectOne(photos + '/print-jobs?asset_id=parallel&kind=creative').flush(null);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button('Print').disabled).toBe(false);
    });
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/parallel/preview');
    expect(element.querySelector('a[download]')?.getAttribute('href')).toBe(photos + '/creative/parallel/download');
    button('Download on phone').click();
    http.expectOne(photos + '/phone-links/settings').flush({ provider: 'local', available: true, test_uploads_allowed: true });
    await Promise.resolve();
    const phone = http.expectOne(photos + '/phone-links');
    expect(phone.request.body).toEqual({ asset_id: 'parallel', kind: 'creative' });
    phone.flush({ url: 'http://192.168.1.2/d/fixture', qr_image: 'data:image/png;base64,aW1hZ2U=',
                  expires_at: '2026-11-19T00:05:00Z' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.querySelector('[aria-label="Parallel Portrait phone download"]')).not.toBeNull();

    button('Print').click();
    const print = http.expectOne(photos + '/print-jobs');
    expect(print.request.body).toEqual({ asset_id: 'parallel', kind: 'creative' });
    print.flush({ id: 'print', state: 'sent', detail: 'Sent to the printer.' });
    await fixture.whenStable();
    fixture.detectChanges();
    button('Original').click();
    fixture.detectChanges();
    http.expectOne(photos + '/print-jobs?asset_id=source&kind=original').flush(null);
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/source/preview');
    expect(element.querySelector('.phone-download')).toBeNull();
    http.verify();
    fixture.destroy();
  });

  it.each([
    ['Winter Drive · Red Car', 'new-year-winter-drive-red-landscape'],
    ['Bright Blue · 2027', 'new-year-bright-blue-landscape'],
    ['Vibrant Celebration · 2027', 'new-year-vibrant-2027-landscape'],
    ['Cozy Winter · 2027', 'new-year-cozy-winter-landscape'],
    ['Festive Pine Cones · Portrait', 'new-year-pine-cones-portrait'],
    ['Fireworks Celebration · Portrait', 'new-year-fireworks-portrait'],
    ['Colorful 2027 · Portrait', 'new-year-colorful-2027-portrait'],
    ['Colorful 2027 · Landscape', 'new-year-colorful-2027-landscape'],
    ['New Horizons · Portrait', 'new-year-new-horizons-portrait'],
    ['Sunrise Journey · Portrait', 'new-year-sunrise-journey-portrait'],
    ['Midnight Party · 2027', 'new-year-midnight-party-landscape'],
    ['Pastel Party · 2027', 'new-year-pastel-party-landscape'],
  ])('opens the New Year collection and selects %s', async (label, treatment) => {
    const { fixture, http, element, button, completeTreatment } = await setUp();
    const newYear = button('New Year Frames');
    const hazar = button('Hazar Frames');
    const frames = element.querySelector<HTMLElement>('#studio-new-year-options')!;
    expect(newYear.getAttribute('aria-expanded')).toBe('false');
    expect(frames.hidden).toBe(true);
    newYear.click();
    fixture.detectChanges();
    expect(hazar.getAttribute('aria-expanded')).toBe('false');
    expect(newYear.getAttribute('aria-expanded')).toBe('true');
    expect(frames.hidden).toBe(false);
    const thumbnails = Array.from(frames.querySelectorAll<HTMLImageElement>('.studio-frame-preview img'));
    expect(thumbnails.length).toBe(16);
    expect(thumbnails.every(image => image.getAttribute('src')?.includes('/frames/new-year-'))).toBe(true);
    expect(thumbnails.map(image => Number(image.width) > Number(image.height))).toEqual([
      false, false, false, false, false, false, false, true, true, true, true, true, true, true, true, true,
    ]);
    expect(Array.from(frames.querySelectorAll('button'), item => item.textContent.trim())).toEqual([
      'Golden Midnight · Portrait', 'Ornate 2027 · Portrait', 'Festive Pine Cones · Portrait',
      'Fireworks Celebration · Portrait', 'Colorful 2027 · Portrait', 'New Horizons · Portrait',
      'Sunrise Journey · Portrait', 'Winter Garland · Landscape',
      'Winter Drive · Blue Car', 'Winter Drive · Red Car',
      'Bright Blue · 2027', 'Vibrant Celebration · 2027', 'Cozy Winter · 2027',
      'Midnight Party · 2027', 'Pastel Party · 2027',
      'Colorful 2027 · Landscape',
    ]);
    await completeTreatment('new-year-golden-midnight-portrait', 'golden');
    expect(button('Golden Midnight · Portrait').getAttribute('aria-pressed')).toBe('true');
    button(label).click();
    const render = http.expectOne(photos + '/creative');
    expect(render.request.body).toMatchObject({ asset_id: 'source', treatment });
    render.flush({ id: 'red-drive', kind: 'creative', state: 'completed', detail: 'Your treatment is ready.' });
    await fixture.whenStable();
    fixture.detectChanges();
    http.expectOne(photos + '/print-jobs?asset_id=red-drive&kind=creative').flush(null);
    expect(element.querySelector('.photo-stage img')?.getAttribute('src')).toBe(photos + '/creative/red-drive/preview');
    expect(element.querySelector('a[download]')?.getAttribute('href')).toBe(photos + '/creative/red-drive/download');
    http.verify();
    fixture.destroy();
  });

  it('polls queued treatments and offers a retry after processing fails', async () => {
    const { fixture, http, element, button } = await setUp();
    button('Portrait Atlas').click();
    const job = { id: 'atlas', kind: 'creative', state: 'queued', detail: 'Waiting to prepare your photo.' };
    http.expectOne(photos + '/creative').flush(job);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.textContent).toContain(job.detail);
    const i18n = TestBed.inject(I18n);
    try {
      i18n.select('tr');
      fixture.detectChanges();
      expect(element.textContent).toContain('Fotoğrafınız hazırlanmak üzere sırada.');
      expect(button('Portre Atlası').getAttribute('aria-pressed')).toBe('true');
      http.expectNone(request => request.method === 'POST');
    } finally {
      i18n.select('en');
    }
    const refreshed = fixture.componentInstance.refresh();
    http.expectOne(photos + '/creative?asset_id=source').flush([
      { ...catalog[0], result: { ...job, state: 'failed', detail: 'This treatment could not be prepared.' } },
      ...catalog.slice(1),
    ]);
    await refreshed;
    fixture.detectChanges();
    expect(element.textContent).toContain('This treatment could not be prepared.');
    button('Try again').click();
    const retry = http.expectOne(photos + '/creative');
    expect(retry.request.body).toEqual({ asset_id: 'source', treatment: 'portrait-atlas', locale: 'en' });
    retry.flush(job);
    await fixture.whenStable();
    http.verify();
    fixture.destroy();
  });
});
