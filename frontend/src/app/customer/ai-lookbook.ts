import { Component, computed, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { AICatalog, PhotoFile } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { TestModeBadge } from '../shared/developer-state';

type Theme = AICatalog['themes'][number];
type PrintFormat = 'auto' | '3:2' | '2:3';

// Source pixel coordinates for the crown of each bundled Lookbook portrait.
const themePortraits: Readonly<Partial<Record<string, { asset: string; width: number; height: number; crown: number;
  localizedAssets?: Readonly<Record<'en' | 'tr', string>> }>>> = {
  astronaut: { asset: 'astronaut', width: 414, height: 621, crown: 46 },
  'red-carpet': { asset: 'lookbook-red-carpet', width: 828, height: 1242, crown: 95 },
  scientist: { asset: 'scientist', width: 994, height: 1242, crown: 29 },
  superhero: { asset: 'entry-superhero', width: 850, height: 1242, crown: 104 },
  'tiny-world': { asset: 'tiny-world', width: 414, height: 621, crown: 12 },
  'coffee-adventure': { asset: 'coffee-adventure', width: 931, height: 1242, crown: 0 },
  'crowd-portrait': { asset: 'crowd-portrait', width: 1696, height: 2528, crown: 0 },
  'limited-edition': { asset: 'limited-edition-en', width: 1696, height: 2528, crown: 0,
    localizedAssets: { en: 'limited-edition-en', tr: 'limited-edition-tr' } },
};

/** Theme selection only. Consent, job ownership and delivery remain with AIPhotography. */
@Component({
  selector: 'app-ai-lookbook',
  imports: [TestModeBadge],
  styleUrl: './ai-lookbook.css',
  template: `
    <section class="lookbook" aria-labelledby="lookbook-title">
      <header class="lookbook-heading">
        <div class="lookbook-copy">
          <div class="lookbook-context">
            <p class="eyebrow">{{ i18n.text('ai.lookbook.eyebrow') }}</p>
          </div>
          <h1 id="lookbook-title">{{ i18n.text('ai.lookbook.title') }}</h1><p class="lookbook-subtitle">{{ i18n.text('ai.lookbook.subtitle') }}</p>
        </div>
        <div class="lookbook-tools">
          <button type="button" class="saved-action" [disabled]="locked() || !hasResults()" (click)="results.emit()">
            <span class="saved-action-label"><span>{{ i18n.text('ai.entry.saved') }}</span><span aria-hidden="true">↗</span></span>
            @if (visibleSavedPreviews().length) {
              <span class="saved-previews" aria-hidden="true">
                @for (photo of visibleSavedPreviews(); track photo.id) {
                  <img [src]="photo.src" alt="" (error)="savedPreviewFailed(photo.id)">
                }
              </span>
            }
          </button>
          <button type="button" class="customer-ticket" [disabled]="locked()" (click)="viewOriginal()">
            @if (!originalFailed()) { <img [src]="previewUrl()" alt="" (error)="originalFailed.set(true)"> }
            <span><small>{{ i18n.text('ai.lookbook.originalPhoto') }}</small><span class="ticket-link">{{ i18n.text('ai.room.viewOriginal') }}</span></span>
          </button>
        </div>
      </header>
      <div class="ai-themes lookbook-themes" role="group" [attr.aria-label]="i18n.text('ai.themes')">
        @for (theme of catalog()?.themes ?? []; track theme.id) {
          <button type="button" class="theme-card" [attr.aria-label]="theme.names[i18n.locale()]"
                  [attr.aria-pressed]="themeId() === theme.id" [disabled]="locked() || busy()" (click)="themeChange.emit(theme.id)">
            <span class="theme-photo">
              @if (portrait(theme.id); as example) {
                <img [src]="'/assets/ai-examples/' + example.asset + '.webp'" class="theme-portrait"
                     [style.--portrait-proportions]="example.height / example.width" [style.--portrait-crown]="example.crown / example.height"
                     [class.red-carpet-portrait]="theme.id === 'red-carpet'"
                     [class.crowd-portrait-example]="theme.id === 'crowd-portrait'"
                     [class.coffee-adventure-example]="theme.id === 'coffee-adventure'"
                     [class.collectible-example]="theme.id === 'limited-edition'" alt="" (error)="imageFailed(theme.id)">
              }
              @else if ((failedImages().get(theme.id) ?? 0) < 2) { <img [src]="theme.thumbnail" alt="" (error)="imageFailed(theme.id)"> }
              @else { <span class="sample-unavailable">{{ i18n.text('ai.entry.exampleUnavailable') }}</span> }
              @if (themeId() === theme.id) { <span class="theme-selected" aria-hidden="true">✓ {{ i18n.text('ai.lookbook.selected') }}</span> }
              @if (theme.processing === 'local') { <span class="theme-local">{{ i18n.text('ai.localProcessing') }}</span> }
            </span>
            <span class="theme-caption">{{ theme.names[i18n.locale()] }}</span>
          </button>
        }
      </div>
      @if (selectedTheme()?.year_selection; as range) {
        <section class="time-machine" aria-labelledby="time-machine-title">
          <div class="year-heading">
            <label id="time-machine-title" for="time-machine-year">{{ i18n.text('ai.timeMachine.chooseYear') }}</label>
            <output for="time-machine-year">{{ year() }}</output>
            <p id="time-machine-hint">{{ i18n.text('ai.timeMachine.hint') }}</p>
          </div>
          <div class="year-controls">
            <div class="year-range">
              <span aria-hidden="true">{{ range.min }}</span>
              <input id="time-machine-year" type="range" [min]="range.min" [max]="range.max" step="1"
                [value]="year()" [disabled]="locked() || busy()" aria-describedby="time-machine-hint"
                [attr.aria-valuetext]="'' + year()" (input)="selectYear($event)">
              <span aria-hidden="true">{{ range.max }}</span>
            </div>
            <div class="decade-shortcuts" role="group" [attr.aria-label]="i18n.text('ai.timeMachine.decades')">
              @for (decade of decades(); track decade) {
                <button type="button" [disabled]="locked() || busy()" [attr.aria-pressed]="year() === decade"
                  (click)="yearChange.emit(decade)">{{ decade }}</button>
              }
            </div>
          </div>
        </section>
      }
      @if (catalog()?.test_notice || catalog()?.provider === 'mock' || unavailableKey() || problem()?.length || timedOut()) {
      <div class="lookbook-notices">
        @if (catalog()?.test_notice || catalog()?.provider === 'mock') { <p class="mock-notice">{{ i18n.text(catalog()?.test_notice ?? 'ai.mockNotice') }}</p> }
        @if (unavailableKey()) {
          <p class="recovery" role="status">{{ i18n.text(unavailableKey()!) }} <button type="button" class="quiet" [disabled]="checking() || locked()" (click)="refresh.emit()">{{ i18n.text('ai.check') }}</button></p>
        }
        @if (problem(); as messages) { <p class="recovery" role="alert">{{ i18n.notices(messages) }}</p> }
        @if (timedOut()) {
          <p class="recovery" role="alert">{{ i18n.text('ai.status.timeout') }} <button type="button" class="quiet" [disabled]="checking() || locked()" (click)="refresh.emit()">{{ i18n.text('ai.check') }}</button></p>
        }
      </div>
      }
      <div class="creation-dock">
        <div class="selection-summary" aria-live="polite">
          <span class="selected-label">{{ i18n.text('ai.lookbook.yourTheme') }}</span>
          <strong>{{ selectedTheme()?.names?.[i18n.locale()] ?? i18n.text('ai.themes') }}@if (selectedTheme()?.year_selection) { · {{ year() }} }</strong>
          <span>{{ i18n.text(catalog()?.test_unlimited ? 'developer.testAllowance' : catalog()?.test_mode === 'live' ? 'developer.liveRemaining' : 'ai.lookbook.remaining', { count: catalog()?.remaining ?? 0 }) }}</span>
        </div>
        <label class="format-field"><span>{{ i18n.text('ai.format') }}</span>
          <select [value]="format()" (change)="selectFormat($event)" [disabled]="locked() || busy()">
            <option value="auto">{{ i18n.text('ai.lookbook.auto', { size: landscape() ? '6 × 4' : '4 × 6' }) }}</option>
            <option value="3:2">{{ i18n.text('ai.lookbook.landscape') }}</option>
            <option value="2:3">{{ i18n.text('ai.lookbook.portrait') }}</option>
          </select>
        </label>
        <div class="create-field">
          <button type="button" class="create-action" [disabled]="!canGenerate()" (click)="create.emit()">{{ i18n.text('ai.lookbook.create') }} <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </section>
    <dialog #originalDialog class="lookbook-original" aria-labelledby="lookbook-original-title">
      <app-test-mode-badge [enabled]="!!catalog()?.test_mode" [source]="photoSource()" />
      <header><h2 id="lookbook-original-title">{{ i18n.text('common.original') }}</h2><button type="button" class="secondary" autofocus (click)="closeOriginal()">{{ i18n.text('ai.lookbook.back') }}</button></header>
      <figure>
        @if (!originalFailed()) { <img [src]="previewUrl()" [alt]="i18n.text('common.original')" (error)="originalFailed.set(true)"> }
        @else { <div><p>{{ i18n.text('ai.entry.originalUnavailable') }}</p><button type="button" class="secondary" (click)="retryOriginal()">{{ i18n.text('common.tryAgain') }}</button></div> }
      </figure>
    </dialog>
  `,
})
export class AILookbook {
  protected readonly i18n = inject(I18n);
  readonly catalog = input.required<AICatalog | null>();
  readonly themeId = input.required<string>();
  readonly originalUrl = input.required<string>();
  readonly landscape = input(true);
  readonly photoSource = input<PhotoFile['source']>(undefined);
  readonly format = input<PrintFormat>('auto');
  readonly year = input(1970);
  readonly locked = input(false);
  readonly busy = input(false);
  readonly checking = input(false);
  readonly canGenerate = input(false);
  readonly hasResults = input(false);
  readonly savedPreviews = input<readonly { id: string; src: string }[]>([]);
  readonly unavailableKey = input<string | null>(null);
  readonly problem = input<UiMessage[] | null>(null);
  readonly timedOut = input(false);
  readonly themeChange = output<string>();
  readonly formatChange = output<PrintFormat>();
  readonly yearChange = output<number>();
  readonly create = output<void>();
  readonly results = output<void>();
  readonly refresh = output<void>();
  readonly selectedTheme = computed(() => this.catalog()?.themes.find(theme => theme.id === this.themeId()));
  readonly decades = computed(() => {
    const range = this.selectedTheme()?.year_selection;
    return range ? [1920, 1950, 1970, 1980, 1990, 2000, 2020].filter(year => year >= range.min && year <= range.max) : [];
  });
  readonly failedImages = signal(new Map<string, number>());
  readonly originalFailed = signal(false);
  private readonly failedSavedPreviews = signal(new Set<string>());
  readonly visibleSavedPreviews = computed(() => this.savedPreviews().filter(photo => !this.failedSavedPreviews().has(photo.id)));
  savedPreviewFailed(id: string): void { this.failedSavedPreviews.update(previous => new Set(previous).add(id)); }
  private readonly originalAttempt = signal(0);
  readonly previewUrl = computed(() => this.originalUrl() + (this.originalAttempt() ? `${this.originalUrl().includes('?') ? '&' : '?'}preview_retry=${this.originalAttempt()}` : ''));
  private readonly originalDialog = viewChild<ElementRef<HTMLDialogElement>>('originalDialog');
  portrait(id: string) {
    const example = !this.failedImages().has(id) && Object.hasOwn(themePortraits, id) ? themePortraits[id] : undefined;
    return example?.localizedAssets ? { ...example, asset: example.localizedAssets[this.i18n.locale()] } : example;
  }
  imageFailed(id: string): void {
    this.failedImages.update(previous => new Map(previous).set(id, (previous.get(id) ?? 0) + 1));
  }
  selectFormat(event: Event): void { this.formatChange.emit((event.target as HTMLSelectElement).value as PrintFormat); }
  selectYear(event: Event): void {
    if (!this.locked() && !this.busy()) this.yearChange.emit((event.target as HTMLInputElement).valueAsNumber);
  }
  viewOriginal(): void { if (!this.locked()) this.originalDialog()?.nativeElement.showModal(); }
  closeOriginal(): void { this.originalDialog()?.nativeElement.close(); }
  retryOriginal(): void { this.originalAttempt.update(value => value + 1); this.originalFailed.set(false); }
}
