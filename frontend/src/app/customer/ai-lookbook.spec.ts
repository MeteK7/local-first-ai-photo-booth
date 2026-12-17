import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { AICatalog } from '../shared/api';
import { I18n } from '../shared/i18n';
import { mockModalDialogs } from '../../testing/modal-dialog';
import { AILookbook } from './ai-lookbook';

const catalog: AICatalog = {
  enabled: true, reason: 'mock', provider: 'mock', remaining: 3, daily_remaining: 50,
  consent_version: 'mock', timeout_seconds: 120, jobs: [], themes: [
    { id: 'custom', names: { en: 'Custom collection', tr: 'Özel koleksiyon' }, thumbnail: '/custom.svg' },
    { id: 'astronaut', names: { en: 'Space portrait', tr: 'Uzay portresi' }, thumbnail: '/configured.svg' },
  ],
};

async function setup() {
  TestBed.configureTestingModule({ providers: [provideTranslateService()] });
  const fixture = TestBed.createComponent(AILookbook);
  for (const [name, value] of Object.entries({ catalog, themeId: 'custom', originalUrl: '/selected-preview', canGenerate: true })) fixture.componentRef.setInput(name, value);
  TestBed.inject(I18n).select('en'); fixture.detectChanges(); await fixture.whenStable();
  return { fixture, component: fixture.componentInstance };
}

describe('Lookbook presentation', () => {
  mockModalDialogs();

  it('selects Coffee Cup Adventure with bilingual names, a complete scene and thumbnail fallback', async () => {
    const { fixture, component } = await setup();
    fixture.componentRef.setInput('catalog', { ...catalog, themes: [...catalog.themes,
      { id: 'coffee-adventure', names: { en: 'Coffee Cup Adventure', tr: 'Kahve Fincanı Macerası' },
        thumbnail: '/coffee-adventure.svg' },
    ] });
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('[aria-label="Coffee Cup Adventure"]') as HTMLButtonElement;
    expect(fixture.nativeElement.querySelectorAll('.theme-card')).toHaveLength(3);
    expect(card.querySelector('img')!.classList.contains('coffee-adventure-example')).toBe(true);
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/assets/ai-examples/coffee-adventure.webp');
    const selected = vi.fn(); component.themeChange.subscribe(selected); card.click();
    expect(selected).toHaveBeenCalledWith('coffee-adventure');
    fixture.componentRef.setInput('themeId', 'coffee-adventure');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(card.getAttribute('aria-label')).toBe('Kahve Fincanı Macerası');
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.nativeElement.querySelector('input[type=range]')).toBeNull();
    card.querySelector('img')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/coffee-adventure.svg');
    fixture.destroy();
  });

  it('localizes the Limited Edition card and its complete packaging preview', async () => {
    const { fixture, component } = await setup();
    fixture.componentRef.setInput('catalog', { ...catalog, themes: [{ id: 'limited-edition',
      names: { en: 'Limited Edition', tr: 'Sınırlı Üretim' }, thumbnail: '/limited-edition.svg' }] });
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.theme-card') as HTMLButtonElement;
    expect(card.getAttribute('aria-label')).toBe('Limited Edition');
    expect(card.querySelector('img')!.classList.contains('collectible-example')).toBe(true);
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/assets/ai-examples/limited-edition-en.webp');
    const selected = vi.fn(); component.themeChange.subscribe(selected); card.click();
    expect(selected).toHaveBeenCalledWith('limited-edition');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(card.getAttribute('aria-label')).toBe('Sınırlı Üretim');
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/assets/ai-examples/limited-edition-tr.webp');
    card.querySelector('img')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/limited-edition.svg');
    fixture.destroy();
  });

  it('shows the full Crowd Portrait example and preserves thumbnail fallback and selection', async () => {
    const { fixture, component } = await setup();
    fixture.componentRef.setInput('catalog', { ...catalog, themes: [{ id: 'crowd-portrait',
      names: { en: 'Crowd Portrait', tr: 'Kalabalıktan Portre' }, thumbnail: '/crowd.svg', processing: 'local' }] });
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.theme-card') as HTMLButtonElement;
    expect(card.querySelector('img')!.classList.contains('crowd-portrait-example')).toBe(true);
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/assets/ai-examples/crowd-portrait.webp');
    expect(card.querySelector('.theme-local')!.textContent).toContain('Processed on this booth');
    const selected = vi.fn(); component.themeChange.subscribe(selected); card.click();
    expect(selected).toHaveBeenCalledWith('crowd-portrait');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(card.getAttribute('aria-label')).toBe('Kalabalıktan Portre');
    expect(card.querySelector('.theme-local')!.textContent).toContain('Bu kabinde işlenir');
    card.querySelector('img')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(card.querySelector('img')!.getAttribute('src')).toBe('/crowd.svg');
    fixture.destroy();
  });

  it('shows the year slider only for Time Machine and emits exact years without generating', async () => {
    const { fixture, component } = await setup();
    const year = vi.fn(), create = vi.fn();
    component.yearChange.subscribe(year); component.create.subscribe(create);
    fixture.componentRef.setInput('catalog', { ...catalog, themes: [...catalog.themes,
      { id: 'time-machine', names: { en: 'Time Machine', tr: 'Zaman Makinesi' }, thumbnail: '/time-machine.svg',
        year_selection: { min: 1920, max: 2026, default: 1970 } },
    ] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type=range]')).toBeNull();
    fixture.componentRef.setInput('themeId', 'time-machine'); fixture.detectChanges();
    const slider = fixture.nativeElement.querySelector('input[type=range]') as HTMLInputElement;
    expect([slider.min, slider.max, slider.step, slider.value]).toEqual(['1920', '2026', '1', '1970']);
    slider.value = '1987'; slider.dispatchEvent(new Event('input'));
    expect(year).toHaveBeenLastCalledWith(1987);
    fixture.componentRef.setInput('year', 1987); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('output').textContent).toContain('1987');
    expect(fixture.nativeElement.querySelector('.selection-summary strong').textContent).toContain('Time Machine · 1987');
    fixture.nativeElement.querySelector('.decade-shortcuts button').click();
    expect(year).toHaveBeenLastCalledWith(1920);
    expect(create).not.toHaveBeenCalled();
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.year-heading label').textContent).toBe('Yılını seç');
    expect(slider.value).toBe('1987');
    fixture.componentRef.setInput('busy', true); fixture.detectChanges();
    expect(slider.disabled).toBe(true);
    expect(Array.from(fixture.nativeElement.querySelectorAll('.decade-shortcuts button') as NodeListOf<HTMLButtonElement>).every(button => button.disabled)).toBe(true);
    const calls = year.mock.calls.length;
    slider.dispatchEvent(new Event('input')); expect(year).toHaveBeenCalledTimes(calls);
    fixture.componentRef.setInput('themeId', 'astronaut'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type=range]')).toBeNull();
    fixture.componentRef.setInput('themeId', 'time-machine'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type=range]').value).toBe('1987');
    fixture.destroy();
  });

  it('labels the original clearly and keeps empty notices out of the live Lookbook', async () => {
    const { fixture } = await setup();
    fixture.componentRef.setInput('catalog', { ...catalog, provider: 'gemini', reason: 'ready' });
    fixture.detectChanges();
    const ticket = fixture.nativeElement.querySelector('.customer-ticket') as HTMLButtonElement;
    expect(ticket.textContent).toContain('YOUR ORIGINAL PHOTO');
    expect(ticket.textContent).not.toContain('Your original is safe');
    expect(fixture.nativeElement.querySelector('.disclosure')).toBeNull();
    expect(fixture.nativeElement.querySelector('.lookbook-notices')).toBeNull();
    expect(fixture.nativeElement.querySelector('.create-field').textContent).not.toContain('your original stays safe');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(ticket.textContent).toContain('ORİJİNAL FOTOĞRAFIN');
    fixture.destroy();
  });

  it('retains simulation disclosures and recovery notices beside the larger theme previews', async () => {
    const { fixture } = await setup();
    expect(fixture.nativeElement.querySelector('.mock-notice')).not.toBeNull();
    fixture.componentRef.setInput('catalog', { ...catalog, provider: 'gemini', reason: 'ready' });
    fixture.componentRef.setInput('problem', [{ key: 'ai.status.replayMiss' }]); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('No saved replay matches');
    fixture.destroy();
  });

  it('uses only configured themes, localized names and the configured thumbnail for custom themes', async () => {
    const { fixture, component } = await setup();
    const cards = fixture.nativeElement.querySelectorAll('.theme-card') as NodeListOf<HTMLButtonElement>;
    expect(cards).toHaveLength(2);
    expect(cards[0].getAttribute('aria-pressed')).toBe('true');
    expect(cards[0].querySelector('img')!.getAttribute('src')).toBe('/custom.svg');
    const selected = vi.fn(); component.themeChange.subscribe(selected); cards[1].click();
    expect(selected).toHaveBeenCalledWith('astronaut');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(cards[0].getAttribute('aria-label')).toBe('Özel koleksiyon');
    expect(cards[1].getAttribute('aria-label')).toBe('Uzay portresi');
    fixture.destroy();
  });

  it('falls back from an unavailable example to its configured thumbnail, then to readable text', async () => {
    const { fixture } = await setup();
    const card = fixture.nativeElement.querySelectorAll('.theme-card')[1];
    card.querySelector('img').dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(card.querySelector('img').getAttribute('src')).toBe('/configured.svg');
    card.querySelector('img').dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(card.querySelector('img')).toBeNull();
    expect(card.textContent).toContain('Example preview unavailable');
    expect(card.disabled).toBe(false);
    fixture.destroy();
  });

  it('shows orientation-aware dimensions, emits format changes and prevents generation when unavailable', async () => {
    const { fixture, component } = await setup();
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(select.options[0].textContent).toContain('6 × 4');
    fixture.componentRef.setInput('landscape', false); fixture.detectChanges();
    expect(select.options[0].textContent).toContain('4 × 6');
    const format = vi.fn(), create = vi.fn(); component.formatChange.subscribe(format); component.create.subscribe(create);
    select.value = '2:3'; select.dispatchEvent(new Event('change')); expect(format).toHaveBeenCalledWith('2:3');
    fixture.componentRef.setInput('canGenerate', false);
    fixture.componentRef.setInput('unavailableKey', 'ai.entry.sessionLimit'); fixture.detectChanges();
    fixture.nativeElement.querySelector('.create-action').click(); expect(create).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain("session's AI generation allowance is used");
    expect(fixture.nativeElement.querySelector('.dock-back')).toBeNull();
    fixture.destroy();
  });

  it('opens only the selected original and retries its preview without creating a generation', async () => {
    const { fixture, component } = await setup();
    const create = vi.fn(); component.create.subscribe(create);
    fixture.nativeElement.querySelector('.customer-ticket').click();
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('img')!.getAttribute('src')).toBe('/selected-preview');
    dialog.querySelector('img')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    component.retryOriginal(); fixture.detectChanges();
    expect(dialog.querySelector('img')!.getAttribute('src')).toBe('/selected-preview?preview_retry=1');
    component.closeOriginal(); expect(dialog.open).toBe(false); expect(create).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('keeps the saved-photo button beside the original and previews completed photos without generating', async () => {
    const { fixture, component } = await setup();
    const results = vi.fn(), create = vi.fn();
    component.results.subscribe(results); component.create.subscribe(create);
    const empty = fixture.nativeElement.querySelector('.lookbook-tools .saved-action') as HTMLButtonElement;
    expect(empty.disabled).toBe(true);
    expect(empty.textContent).toContain('View saved AI photos');
    expect(empty.querySelector('img')).toBeNull();
    fixture.componentRef.setInput('hasResults', true);
    fixture.componentRef.setInput('savedPreviews', [{ id: 'saved-1', src: '/saved-1/preview' }, { id: 'saved-2', src: '/saved-2/preview' }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.lookbook-nav')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Back to experiences');
    const saved = fixture.nativeElement.querySelector('.lookbook-tools .saved-action') as HTMLButtonElement;
    expect(saved.nextElementSibling?.classList.contains('customer-ticket')).toBe(true);
    expect(saved.querySelectorAll('.saved-previews img')).toHaveLength(2);
    saved.querySelector('img')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(saved.querySelectorAll('.saved-previews img')).toHaveLength(1);
    expect(saved.textContent).toContain('View saved AI photos'); saved.click();
    expect(results).toHaveBeenCalledOnce(); expect(create).not.toHaveBeenCalled();
    fixture.componentRef.setInput('locked', true); fixture.detectChanges();
    expect(saved.disabled).toBe(true); saved.click(); expect(results).toHaveBeenCalledOnce();
    fixture.destroy();
  });
});
