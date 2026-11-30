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
    expect(fixture.nativeElement.querySelector('.lookbook-nav .quiet').disabled).toBe(false);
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

  it('uses Back to experiences as its navigation without creating a generation', async () => {
    const { fixture, component } = await setup();
    const experiences = vi.fn(), create = vi.fn();
    component.experiences.subscribe(experiences); component.create.subscribe(create);
    expect(fixture.nativeElement.textContent).not.toContain('Back to Classic');
    const back = fixture.nativeElement.querySelector('.lookbook-nav .quiet') as HTMLButtonElement;
    expect(back.textContent).toContain('Back to experiences'); back.click();
    expect(experiences).toHaveBeenCalledOnce(); expect(create).not.toHaveBeenCalled();
    fixture.componentRef.setInput('locked', true); fixture.detectChanges();
    expect(back.disabled).toBe(true); back.click(); expect(experiences).toHaveBeenCalledOnce();
    fixture.destroy();
  });
});
