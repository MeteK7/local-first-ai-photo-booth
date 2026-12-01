import { AfterViewInit, Component, computed, effect, ElementRef, inject, input, OnDestroy, output, signal, viewChild } from '@angular/core';
import { AIJob, PhotoFile } from '../shared/api';
import { TestModeBadge } from '../shared/developer-state';
import { I18n, languages, UiMessage } from '../shared/i18n';

/** Presentation only: the parent retains ownership of the persistent generation job. */
@Component({
  selector: 'app-ai-colour-room',
  imports: [TestModeBadge],
  styleUrl: './ai-colour-room.css',
  template: `
    <dialog #dialog class="colour-room" [class.is-revealed]="revealed()" [class.quiet-mode]="quiet()"
            [class.is-stopped]="stopped() || previewFailed()"
            [class.notice-mode]="hasNotice()"
            [attr.aria-labelledby]="viewingOriginal() ? 'original-view-title' : hasNotice() ? 'colour-notice-title' : 'colour-room-title'" (cancel)="leave($event)">
      <app-test-mode-badge [enabled]="testMode()" [source]="photoSource()" />
      <div class="colour-installation" aria-hidden="true">
        <div class="colour-plane plane-apricot"></div><div class="colour-plane plane-blue"></div>
        <div class="colour-plane plane-coral"></div><div class="colour-disc"></div><div class="colour-line"></div>
      </div>
      <header class="room-header">
        <span class="room-brand">{{ i18n.text('common.brand') }} <small>/ {{ i18n.text('ai.title') }}</small></span>
        <div class="room-tools">
          <div class="room-languages" role="group" [attr.aria-label]="i18n.text('common.language')">
            @for (language of languages; track language.code) {
              <button type="button" [attr.aria-pressed]="i18n.locale() === language.code"
                      (click)="i18n.select(language.code)">{{ language.name }}</button>
            }
          </div>
          <button type="button" class="quiet-action" [attr.aria-pressed]="quiet()" (click)="quiet.set(!quiet())">
            {{ i18n.text(quiet() ? 'ai.room.motionOff' : 'ai.room.quiet') }}
          </button>
        </div>
      </header>
      <div class="room-body" [hidden]="viewingOriginal()">
        <div class="room-heading">
          <p class="room-overline">{{ i18n.text('ai.room.name') }}</p>
          <h2 id="colour-room-title"><span>{{ i18n.text('ai.room.title') }}</span>{{ ' ' }}<em>{{ i18n.text('ai.room.possibility') }}</em></h2>
          <p class="room-supporting" role="status">
            {{ i18n.text(revealed() ? 'ai.room.ready' : job().state === 'completed' ? 'ai.room.opening' : stopped() ? 'ai.room.stopped' : 'ai.room.creating') }}
          </p>
        </div>
        <figure class="room-portrait">
          <div class="portrait-stack" [style.aspect-ratio]="revealed() ? job().aspect_ratio.replace(':', ' / ') : originalRatio()">
            <img class="room-original" [src]="originalUrl()" [alt]="i18n.text('common.original')">
            @if (job().state === 'completed') {
              @for (attempt of [previewAttempt()]; track attempt) {
                <img class="room-result" [src]="previewUrl()" [alt]="i18n.text('ai.result')"
                     [attr.aria-hidden]="!revealed()" (load)="imageLoaded($event)" (error)="imageFailed()">
              }
            }
          </div>
          <figcaption>{{ i18n.text(revealed() ? 'ai.result' : 'common.original') }}</figcaption>
        </figure>
        <aside class="room-aside">
          <p class="room-overline">{{ theme() }}</p>
          @if (hasNotice()) { <h3 id="colour-notice-title">{{ i18n.text('ai.room.safe') }}</h3> }
          @if (previewFailed()) {
            <p class="room-notice" role="alert">{{ i18n.text('ai.room.previewFailed') }}</p>
            <button type="button" class="room-secondary" (click)="retryPreview()">{{ i18n.text('ai.room.retryPreview') }}</button>
          } @else if (stopped()) {
            <p class="room-notice" role="alert">{{ failureText() }}</p>
            <button type="button" class="room-secondary" [disabled]="checking()" (click)="retry.emit()">{{ i18n.text('ai.check') }}</button>
            <button type="button" class="room-secondary" (click)="done.emit()">{{ i18n.text('ai.room.themes') }}</button>
          } @else if (!revealed()) {
            <p class="room-invitation">{{ i18n.text('ai.room.sameYou') }}</p>
            <p class="room-supporting">{{ i18n.text('ai.room.wander') }}</p>
            @if (problem(); as notices) {
              <p class="room-notice" role="alert">{{ i18n.notices(notices) }}</p>
              <button type="button" class="room-secondary" [disabled]="checking()" (click)="retry.emit()">{{ i18n.text('ai.check') }}</button>
            }
          }
        </aside>
      </div>
      @if (viewingOriginal()) {
        <figure class="original-view" aria-labelledby="original-view-title">
          <img [src]="originalUrl()" [alt]="i18n.text('common.original')">
          <figcaption id="original-view-title">{{ i18n.text('ai.room.originalUnchanged') }}</figcaption>
        </figure>
      }
      <footer class="room-footer">
        <div class="room-wait">
          <div class="room-time" role="status" aria-live="off">
            <span class="elapsed">{{ elapsed() }}</span><span>{{ i18n.text('ai.room.elapsed') }}</span>
            <span class="time-divider" aria-hidden="true"></span>
            <span>{{ i18n.text(job().state === 'completed' ? 'ai.status.completed' : stopped() ? 'ai.room.waitEnded' : 'ai.room.maximum', { seconds: timeoutSeconds() }) }}</span>
          </div>
          <p class="room-safe">{{ i18n.text('ai.room.safe') }}</p>
        </div>
        <div class="room-actions">
          @if (revealed()) {
            <button type="button" class="room-primary" (click)="done.emit()">{{ i18n.text('ai.room.continue') }} <span aria-hidden="true">→</span></button>
          }
          <button type="button" class="original-action" [attr.aria-pressed]="viewingOriginal()" (click)="viewingOriginal.set(!viewingOriginal())">
            {{ i18n.text(viewingOriginal() ? 'ai.room.backExperience' : 'ai.room.viewOriginal') }}
          </button>
          <button type="button" class="room-secondary" (click)="back.emit()">{{ i18n.text('ai.room.classic') }}</button>
        </div>
      </footer>
    </dialog>
  `,
})
export class AIColourRoom implements AfterViewInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  protected readonly languages = languages;
  readonly job = input.required<AIJob>();
  readonly originalUrl = input.required<string>();
  readonly originalRatio = input(3 / 2);
  readonly resultUrl = input.required<string>();
  readonly theme = input.required<string>();
  readonly timeoutSeconds = input(120);
  readonly timedOut = input(false);
  readonly problem = input<UiMessage[] | null>(null);
  readonly checking = input(false);
  readonly testMode = input(false);
  readonly photoSource = input<PhotoFile['source']>(undefined);
  readonly back = output<void>();
  readonly done = output<void>();
  readonly retry = output<void>();
  readonly quiet = signal(false);
  readonly viewingOriginal = signal(false);
  readonly revealed = signal(false);
  readonly previewFailed = signal(false);
  readonly previewAttempt = signal(0);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly openedAt = Date.now();
  private readonly now = signal(this.openedAt);
  private readonly endedAt = signal<number | null>(null);
  private destroyed = false;
  private imageVersion = 0;
  private readonly clock = setInterval(() => this.now.set(Date.now()), 1000);
  private readonly deadline = computed(() => {
    const deadline = Date.parse(this.job().deadline_at);
    return Number.isFinite(deadline) ? deadline : this.openedAt + this.timeoutSeconds() * 1000;
  });
  readonly stopped = computed(() => this.job().state !== 'completed' &&
    (this.timedOut() || this.now() >= this.deadline() || !['queued', 'processing'].includes(this.job().state)));
  readonly hasNotice = computed(() => this.previewFailed() || this.stopped() || (!!this.problem()?.length && !this.revealed()));
  readonly elapsed = computed(() => {
    const end = this.endedAt() ?? this.now();
    const seconds = Math.max(0, Math.min(this.timeoutSeconds(), Math.floor((end - this.deadline()) / 1000 + this.timeoutSeconds())));
    return `${this.i18n.number(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
  });
  readonly previewUrl = computed(() => this.previewAttempt()
    ? `${this.resultUrl()}?preview_attempt=${this.previewAttempt()}` : this.resultUrl());
  private readonly completedJobId = computed(() => this.job().state === 'completed' ? this.job().id : null);
  private readonly terminalJobId = computed(() => ['queued', 'processing'].includes(this.job().state) ? null : this.job().id);
  readonly failureText = computed(() => this.job().messages.length
    ? this.i18n.notices(this.job().messages)
    : this.i18n.text(this.job().state === 'queued' || this.job().state === 'processing' ? 'ai.status.timeout' : 'ai.status.failed'));

  constructor() {
    effect(() => { if (this.terminalJobId()) this.endedAt.set(Date.now()); });
    effect(onCleanup => {
      if (!this.completedJobId()) return;
      this.previewAttempt();
      this.imageVersion++;
      // Covers a stalled image request as well as a decode that never settles.
      const timer = setTimeout(() => { if (!this.revealed()) this.imageFailed(); }, 15_000);
      onCleanup(() => clearTimeout(timer));
    });
  }

  ngAfterViewInit(): void { this.dialog().nativeElement.showModal(); }

  async imageLoaded(event: Event): Promise<void> {
    const image = event.target as HTMLImageElement;
    const version = this.imageVersion;
    try {
      await image.decode();
      if (!this.destroyed && this.job().state === 'completed' && version === this.imageVersion && !this.previewFailed() && image.naturalWidth > 0) {
        this.revealed.set(true);
      }
    } catch { if (!this.destroyed && version === this.imageVersion) this.imageFailed(); }
  }

  imageFailed(): void { if (!this.destroyed && !this.revealed()) this.previewFailed.set(true); }
  retryPreview(): void {
    this.imageVersion++;
    this.previewFailed.set(false);
    this.previewAttempt.update(value => value + 1);
  }
  leave(event: Event): void { event.preventDefault(); this.back.emit(); }
  ngOnDestroy(): void {
    this.destroyed = true;
    this.imageVersion++;
    clearInterval(this.clock);
    this.dialog().nativeElement.close();
  }
}
