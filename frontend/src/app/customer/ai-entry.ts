import { Component, computed, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { AICatalog } from '../shared/api';
import { I18n } from '../shared/i18n';

@Component({
  selector: 'app-ai-entry',
  styleUrl: './ai-entry.css',
  template: `
    <section class="ai-entrance" [class.consent-screen]="screen() === 'consent'" aria-labelledby="ai-entry-title">
      <header class="entry-heading">
        <h1 id="ai-entry-title">{{ i18n.text(screen() === 'choice' ? 'ai.entry.title' : 'ai.entry.consentTitle') }}</h1>
        @if (screen() === 'choice') { <p class="entry-safe">{{ i18n.text('ai.room.safe') }}</p> }
      </header>
      @if (screen() === 'choice') {
        <div class="experience-choice" [attr.aria-label]="i18n.text('ai.choice')">
          <article class="ai-hero" [class.ai-unavailable]="!!unavailableKey()" aria-labelledby="ai-hero-title">
            <div class="ai-introduction">
              <p class="eyebrow">{{ i18n.text('ai.entry.signature') }}</p>
              <h2 id="ai-hero-title">{{ i18n.text('ai.title') }}</h2>
              <figure class="captured-photo">
                <div class="captured-thumbnail">
                  @if (!originalFailed()) { <img [src]="previewUrl()" [alt]="i18n.text('common.original')" (error)="originalFailed.set(true)"> }
                  @else { <span>{{ i18n.text('ai.room.safe') }}</span> }
                </div>
                <figcaption>{{ i18n.text('ai.entry.captured') }}</figcaption>
              </figure>
              @if (unavailableKey()) { <p class="entry-notice" role="status">{{ i18n.text(unavailableKey()!) }}</p> }
              <div class="ai-entry-actions">
                <button type="button" class="entry-primary ai-choice-action" [disabled]="locked() || !canOpen()" (click)="chooseAI.emit()">
                  {{ i18n.text(saved() ? 'ai.entry.saved' : pending() ? 'ai.entry.resume' : 'ai.entry.chooseAI') }} <span aria-hidden="true">→</span>
                </button>
                @if (unavailableKey()) {
                  <button type="button" class="entry-secondary availability-action" [disabled]="locked() || checking()" (click)="refresh.emit()">{{ i18n.text('ai.check') }}</button>
                }
              </div>
              <p class="entry-caption privacy-caption">{{ i18n.text('ai.entry.noUpload') }}</p>
            </div>
            <div class="example-gallery">
              <div class="example-portraits">
                @for (example of examples; track example.id) {
                  <figure [class.example-failed]="failedExamples().has(example.id)" [class.example-superhero]="example.id === 'superhero'">
                    <img [src]="example.src" alt="" (error)="exampleFailed(example.id)" [hidden]="failedExamples().has(example.id)">
                    @if (failedExamples().has(example.id)) { <span class="example-placeholder">{{ i18n.text('ai.entry.exampleUnavailable') }}</span> }
                    <figcaption>{{ exampleName(example.id) }}</figcaption>
                  </figure>
                }
              </div>
              <p class="entry-caption example-disclosure">{{ i18n.text('ai.entry.illustrative') }}</p>
            </div>
          </article>
          <article class="classic-card" aria-labelledby="classic-card-title">
            <div class="classic-art">
              <img src="/assets/ai-examples/new-year.webp" [alt]="i18n.text('ai.entry.frameExample')">
              <div><p class="eyebrow">{{ i18n.text('ai.entry.classicCollection') }}</p><h2>{{ i18n.text('ai.entry.beautiful') }}</h2></div>
            </div>
            <div class="classic-summary">
              <h2 id="classic-card-title">{{ i18n.text('ai.entry.classicStudio') }}</h2>
              <p>{{ i18n.text('ai.entry.classicDescription') }}</p>
              <p class="new-year-hint">{{ i18n.text('ai.entry.newYear') }}</p>
              <button type="button" class="classic-choice-action" [disabled]="locked()" (click)="chooseClassic.emit()">{{ i18n.text('ai.entry.chooseClassic') }} <span aria-hidden="true">→</span></button>
            </div>
          </article>
        </div>
      } @else {
        <div class="consent-layout">
          <figure class="consent-photograph">
            <div class="consent-image">
              @if (!originalFailed()) { <img [src]="previewUrl()" [alt]="i18n.text('common.original')" (error)="originalFailed.set(true)"> }
              @else {
                <div class="original-unavailable"><p>{{ i18n.text('ai.entry.originalUnavailable') }}</p><button type="button" class="entry-secondary" (click)="retryOriginal()">{{ i18n.text('common.tryAgain') }}</button></div>
              }
            </div>
          </figure>
          <div class="consent-copy">
            <button #privacyTrigger type="button" class="privacy-notice-link" aria-haspopup="dialog"
              aria-controls="ai-privacy-notice" (click)="openPrivacyNotice()">
              <span class="consent-icon document-icon" aria-hidden="true"></span>
              <span>{{ i18n.text('ai.privacyNoticeLink') }}</span>
              <span class="consent-icon chevron-icon" aria-hidden="true"></span>
            </button>
            <label class="consent-check">
              <input type="checkbox" [checked]="consented()" (change)="consentChanged($event)">
              <span>{{ i18n.text('ai.consentCheck') }}</span>
            </label>
            <div class="consent-actions">
              <button type="button" class="entry-primary consent-tile" [disabled]="!consented() || locked()" (click)="agree.emit()">
                <span class="consent-icon sparkle-icon tile-symbol" aria-hidden="true"></span>
                <span class="tile-label">{{ i18n.text('ai.continue') }}</span>
                <span class="tile-forward" aria-hidden="true"><span class="consent-icon forward-icon"></span></span>
              </button>
              <button type="button" class="entry-secondary consent-tile" [disabled]="locked()" (click)="backClassic.emit()">
                <span class="consent-icon camera-icon tile-symbol" aria-hidden="true"></span>
                <span class="consent-icon back-icon tile-back" aria-hidden="true"></span>
                <span class="tile-label">{{ i18n.text('ai.room.classic') }}</span>
              </button>
            </div>
          </div>
        </div>
        <dialog #privacyDialog id="ai-privacy-notice" class="privacy-notice" aria-labelledby="ai-privacy-notice-title"
          (close)="restorePrivacyFocus()" (keydown)="trapPrivacyTab($event)">
          <header class="privacy-notice-heading">
            <h2 id="ai-privacy-notice-title" tabindex="-1" autofocus>{{ i18n.text('ai.privacyNoticeTitle') }}</h2>
            <button type="button" class="entry-secondary" (click)="closePrivacyNotice()">{{ i18n.text('ai.privacyNoticeClose') }}</button>
          </header>
          <div #privacyCopy class="privacy-notice-copy" tabindex="0" role="region" aria-labelledby="ai-privacy-notice-title">
            <p>{{ i18n.text('ai.entry.onlySelected') }}. {{ i18n.text(hasPreviousJobs() ? 'ai.entry.noNewUpload' : 'ai.entry.notSent') }}</p>
            <div class="consent-notice">
              @if (catalog()?.test_notice) { <p>{{ i18n.text(catalog()!.test_notice!) }}</p> }
              @if (catalog()?.provider === 'mock' && !catalog()?.test_notice) { <p>{{ i18n.text('ai.mockNotice') }}</p> }
              @else if (catalog()?.provider !== 'mock') {
                <p>{{ i18n.text('ai.entry.externalNotice') }}</p>
                <p>{{ i18n.text('ai.entry.retentionNotice') }}</p>
                <p>{{ i18n.text('ai.entry.localNotice') }}</p>
              }
            </div>
            <p>{{ i18n.text('ai.entry.continueNotice') }}</p>
            @if (unavailableKey()) { <p class="entry-notice" role="status">{{ i18n.text(unavailableKey()!) }}</p> }
          </div>
        </dialog>
      }
    </section>
  `,
})
export class AIEntry {
  protected readonly i18n = inject(I18n);
  readonly screen = input.required<'choice' | 'consent'>();
  readonly originalUrl = input.required<string>();
  readonly catalog = input<AICatalog | null>(null);
  readonly unavailableKey = input<string | null>(null);
  readonly canOpen = input(false);
  readonly locked = input(false);
  readonly checking = input(false);
  readonly consented = input(false);
  readonly saved = input(false);
  readonly pending = input(false);
  readonly hasPreviousJobs = input(false);
  readonly chooseAI = output<void>();
  readonly chooseClassic = output<void>();
  readonly backClassic = output<void>();
  readonly agree = output<void>();
  readonly consentChange = output<boolean>();
  readonly refresh = output<void>();
  readonly originalFailed = signal(false);
  readonly failedExamples = signal(new Set<string>());
  private readonly originalAttempt = signal(0);
  private readonly privacyDialog = viewChild<ElementRef<HTMLDialogElement>>('privacyDialog');
  private readonly privacyTrigger = viewChild<ElementRef<HTMLButtonElement>>('privacyTrigger');
  private readonly privacyCopy = viewChild<ElementRef<HTMLElement>>('privacyCopy');
  readonly previewUrl = computed(() => this.originalAttempt() ? `${this.originalUrl()}?preview_attempt=${this.originalAttempt()}` : this.originalUrl());
  protected readonly examples = [
    { id: 'astronaut', src: '/assets/ai-examples/astronaut.webp' },
    { id: 'superhero', src: '/assets/ai-examples/entry-superhero.webp' },
    { id: 'red-carpet', src: '/assets/ai-examples/red-carpet.webp' },
  ];

  constructor() { effect(() => { this.originalUrl(); this.originalFailed.set(false); this.originalAttempt.set(0); }); }
  exampleName(id: string): string {
    return this.catalog()?.themes.find(theme => theme.id === id)?.names[this.i18n.locale()] ?? this.i18n.text(`ai.entry.example.${id}`);
  }
  exampleFailed(id: string): void { this.failedExamples.update(previous => new Set([...previous, id])); }
  consentChanged(event: Event): void { this.consentChange.emit((event.target as HTMLInputElement).checked); }
  openPrivacyNotice(): void {
    const dialog = this.privacyDialog()?.nativeElement;
    if (dialog && !dialog.open) {
      dialog.showModal();
      this.privacyCopy()!.nativeElement.scrollTop = 0;
    }
  }
  closePrivacyNotice(): void { this.privacyDialog()?.nativeElement.close(); }
  restorePrivacyFocus(): void { this.privacyTrigger()?.nativeElement.focus({ preventScroll: true }); }
  trapPrivacyTab(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
    const dialog = this.privacyDialog()?.nativeElement;
    const first = dialog?.querySelector<HTMLButtonElement>('button');
    const last = this.privacyCopy()?.nativeElement;
    const active = dialog?.ownerDocument.activeElement;
    if (event.shiftKey && (active === first || active === dialog?.querySelector('h2'))) {
      event.preventDefault(); last?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault(); first?.focus();
    }
  }
  retryOriginal(): void { this.originalFailed.set(false); this.originalAttempt.update(value => value + 1); }
}
