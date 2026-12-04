import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockModalDialogs } from '../../testing/modal-dialog';
import { AIJob } from '../shared/api';
import { I18n } from '../shared/i18n';
import { AIColourRoom } from './ai-colour-room';

function setup(overrides: Partial<AIJob> = {}) {
  TestBed.configureTestingModule({ providers: [provideTranslateService()] });
  TestBed.inject(I18n).select('en');
  const fixture = TestBed.createComponent(AIColourRoom);
  const job: AIJob = { id: 'mock-job', kind: 'effect', state: 'processing', theme_id: 'astronaut',
    provider: 'mock', messages: [], deadline_at: new Date(Date.now() + 120_000).toISOString(), aspect_ratio: '2:3', ...overrides };
  fixture.componentRef.setInput('job', job);
  fixture.componentRef.setInput('theme', 'Astronaut');
  fixture.componentRef.setInput('originalUrl', '/original/preview');
  fixture.componentRef.setInput('resultUrl', '/ai/mock-job/preview');
  fixture.detectChanges();
  return { fixture, job, component: fixture.componentInstance, element: fixture.nativeElement as HTMLElement };
}

function loadImage(image: HTMLImageElement, decode: () => Promise<void> = () => Promise.resolve()) {
  Object.defineProperty(image, 'decode', { value: decode });
  Object.defineProperty(image, 'naturalWidth', { value: 800 });
  image.dispatchEvent(new Event('load'));
}

describe('Colour Room', () => {
  mockModalDialogs();
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('uses the persistent deadline for honest elapsed time, including after reload', () => {
    const { fixture, element } = setup({ deadline_at: new Date(Date.now() + 90_000).toISOString() });
    expect(element.querySelector('dialog')?.open).toBe(true);
    expect(element.querySelector('.elapsed')?.textContent).toBe('0:30');
    vi.advanceTimersByTime(12_000); fixture.detectChanges();
    expect(element.querySelector('.elapsed')?.textContent).toBe('0:42');
    expect(element.textContent).toContain('Up to 120 seconds');
    expect(element.querySelector('.room-result')).toBeNull();
    fixture.destroy();
  });

  it('reveals only the completed, decoded image, including across a catalogue refresh', async () => {
    const { fixture, element, component, job } = setup();
    fixture.componentRef.setInput('job', { ...job, state: 'completed' }); fixture.detectChanges();
    const image = element.querySelector('.room-result') as HTMLImageElement;
    expect(image.getAttribute('aria-hidden')).toBe('true');
    expect(component.revealed()).toBe(false);
    let resolve!: () => void;
    loadImage(image, () => new Promise<void>(done => resolve = done));
    // The completed job is refreshed while its image is still decoding.
    fixture.componentRef.setInput('job', { ...job, state: 'completed' }); fixture.detectChanges();
    expect(component.revealed()).toBe(false);
    resolve(); await Promise.resolve(); fixture.detectChanges();
    expect(component.revealed()).toBe(true);
    expect(element.querySelector('.colour-room')?.classList.contains('is-revealed')).toBe(true);
    expect(element.querySelector('.room-primary')?.textContent).toContain('Continue to my photo');
    const done = vi.fn(); component.done.subscribe(done);
    (element.querySelector('.room-primary') as HTMLButtonElement).click();
    expect(done).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('times out a stalled preview and retries only its image, ignoring an old decode', async () => {
    const { fixture, element, component } = setup({ state: 'completed' });
    let oldResolve!: () => void;
    loadImage(element.querySelector('.room-result') as HTMLImageElement, () => new Promise<void>(done => oldResolve = done));
    vi.advanceTimersByTime(15_000); fixture.detectChanges();
    expect(component.previewFailed()).toBe(true);
    expect(element.textContent).toContain("This won't use another generation");
    component.retryPreview();
    oldResolve(); await Promise.resolve(); fixture.detectChanges();
    expect(component.revealed()).toBe(false);
    const retry = element.querySelector('.room-result') as HTMLImageElement;
    expect(retry.getAttribute('src')).toBe('/ai/mock-job/preview?preview_attempt=1');
    loadImage(retry); await Promise.resolve(); fixture.detectChanges();
    expect(component.revealed()).toBe(true);
    fixture.destroy();
  });

  it('handles a failed image request without losing the original', () => {
    const { fixture, element, component } = setup({ state: 'completed' });
    element.querySelector('.room-result')!.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(component.previewFailed()).toBe(true);
    expect(component.revealed()).toBe(false);
    (element.querySelector('.original-action') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(element.querySelector('.original-view img')?.getAttribute('src')).toBe('/original/preview');
    expect(element.querySelector('dialog')?.getAttribute('aria-labelledby')).toBe('original-view-title');
    fixture.destroy();
  });

  it('ends the atmosphere at the deadline and retains Classic and status recovery', () => {
    const { fixture, element, component } = setup();
    vi.advanceTimersByTime(120_000); fixture.detectChanges();
    expect(component.stopped()).toBe(true);
    expect(element.querySelector('.elapsed')?.textContent).toBe('2:00');
    expect(element.textContent).toContain('AI took too long');
    expect(element.querySelector('.colour-room')?.classList.contains('is-stopped')).toBe(true);
    const back = vi.fn(); component.back.subscribe(back);
    const cancel = new Event('cancel', { cancelable: true });
    element.querySelector('dialog')!.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(back).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('explains a content refusal and can change language and disable motion in place', () => {
    const { fixture, element, component } = setup({ state: 'failed', messages: [{ key: 'ai.status.refused' }] });
    expect(element.textContent).toContain('content policy');
    TestBed.inject(I18n).select('tr'); fixture.detectChanges();
    expect(element.textContent).toContain('içerik politikası');
    const elapsedAtFailure = component.elapsed();
    vi.advanceTimersByTime(5000); fixture.detectChanges();
    expect(component.elapsed()).toBe(elapsedAtFailure);
    (element.querySelector('.quiet-action') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(component.quiet()).toBe(true);
    expect(element.querySelector('.quiet-action')?.textContent).toContain('Hareket kapalı');
    expect(element.querySelector('.room-original')?.getAttribute('src')).toBe('/original/preview');
    fixture.destroy();
  });

  it('ignores a decode that finishes after the customer leaves', async () => {
    const { fixture, element, component } = setup({ state: 'completed' });
    let resolve!: () => void;
    loadImage(element.querySelector('.room-result') as HTMLImageElement, () => new Promise<void>(done => resolve = done));
    const dialog = element.querySelector('dialog')!;
    fixture.destroy(); resolve(); await Promise.resolve();
    expect(component.revealed()).toBe(false);
    expect(dialog.open).toBe(false);
  });
});
