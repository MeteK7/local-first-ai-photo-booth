import { Component, computed, ElementRef, inject, input, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { AICatalog, AIJob, Api, message, PhotoFile } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { CreativeStudio } from './creative-studio';
import { PhoneDownloadAction } from './phone-download';
import { PhotoPrintAction } from './photo-print';
import { AIColourRoom } from './ai-colour-room';
import { AIEntry } from './ai-entry';
import { AILookbook } from './ai-lookbook';

@Component({
  selector: 'app-ai-photography',
  imports: [CreativeStudio, PhoneDownloadAction, PhotoPrintAction, AIColourRoom, AIEntry, AILookbook],
  styleUrl: './ai-photography.css',
  template: `
    <app-creative-studio [photo]="photo()" [sessionBusy]="sessionBusy()" [hidden]="mode() !== 'classic'">
    @if (mode() === 'classic') {
    <div class="studio-experience-controls">
    <nav class="actions ai-preview" [attr.aria-label]="i18n.text('ai.choice')">
      <button class="secondary" [disabled]="locked()" (click)="choose()">{{ i18n.text('ai.choice') }}</button>
      <button class="secondary" [attr.aria-pressed]="mode() === 'classic'" [disabled]="locked()"
              (click)="classic()">{{ i18n.text('ai.classic') }}</button>
      <button class="secondary" [attr.aria-pressed]="mode() !== 'classic'"
              [disabled]="locked() || !canOpen()" (click)="open()">{{ i18n.text('ai.title') }}</button>
    </nav>
    @if (!catalog()?.enabled) {
      <p role="status">{{ i18n.text(unavailableKey() ?? 'ai.status.unavailable') }}</p>
      <button class="secondary" [disabled]="checking()" (click)="refresh()">{{ i18n.text('ai.check') }}</button>
    }
    </div>
    }
    </app-creative-studio>
    @if (mode() === 'choice' || mode() === 'consent') {
      <app-ai-entry [screen]="mode() === 'choice' ? 'choice' : 'consent'"
        [originalUrl]="api.photoUrl(photo(), 'preview', 'single')" [catalog]="catalog()"
        [unavailableKey]="unavailableKey()" [canOpen]="canOpen()" [locked]="locked()" [checking]="checking()"
        [consented]="consented()" [saved]="!catalog()?.enabled && results().length > 0 && !pending()" [pending]="pending()"
        [hasPreviousJobs]="jobs().length > 0"
        (chooseAI)="open()" (chooseClassic)="openClassic()" (backClassic)="classic()"
        (agree)="continue()" (consentChange)="consented.set($event)" (refresh)="refresh()" />
    }
    @if (showLookbook()) {
      @defer (on immediate) {
      <app-ai-lookbook [catalog]="catalog()" [themeId]="themeId()" [format]="format()" [year]="year()"
        [originalUrl]="api.photoUrl(photo(), 'preview', 'single')" [landscape]="photo().width >= photo().height"
        [locked]="locked()" [busy]="pending() || sending()" [checking]="checking()" [canGenerate]="canGenerate()" [photoSource]="photo().source"
        [hasResults]="results().length > 0" [savedPreviews]="savedPreviews()" [unavailableKey]="unavailableKey()" [timedOut]="timedOut()"
        [problem]="lookbookProblem()" (themeChange)="themeId.set($event)" (formatChange)="format.set($event)" (yearChange)="year.set($event)"
        (create)="generate()" (refresh)="refresh()"
        (results)="galleryRequested.set(false)" />
      } @placeholder { <p role="status">{{ i18n.text('ai.themes') }}</p> }
        @error {
          <p role="alert">{{ i18n.text('ai.status.unavailable') }}</p>
          <button class="secondary" (click)="classic()">{{ i18n.text('ai.room.classic') }}</button>
        }
    }
    @if (mode() === 'themes' && !showLookbook()) {
      <section class="ai-panel ai-results-screen" aria-labelledby="ai-result-title">
        <header class="results-header">
          <div class="results-heading">
            <h1 #resultHeading id="ai-result-title" tabindex="-1">{{ i18n.text('ai.result') }}</h1>
            <div class="results-context">
              <p>{{ i18n.text('ai.gallery.photoNumber', { number: selectedNumber() }) }} <span aria-hidden="true">·</span> {{ selected() ? jobName(selected()!) : '' }}</p>
            </div>
          </div>
          <div class="results-next-actions">
            <div class="next-action">
              <button type="button" class="primary create-another" [disabled]="!canChooseTheme()" (click)="openLookbook()">
                <span>{{ i18n.text('ai.gallery.create') }}</span><span aria-hidden="true">→</span>
              </button>
              <p>{{ i18n.text(catalog()?.test_unlimited ? 'developer.testAllowance' : catalog()?.test_mode === 'live' ? 'developer.liveRemaining' : 'ai.gallery.createHint', { count: catalog()?.remaining ?? 0 }) }}</p>
            </div>
          </div>
          <nav class="results-navigation" [attr.aria-label]="i18n.text('ai.choice')">
            <button type="button" class="results-experiences" [disabled]="locked()" (click)="choose()">{{ i18n.text('ai.gallery.experiences') }}</button>
          </nav>
        </header>
        <div class="results-notices">
          @if (catalog()?.test_notice || catalog()?.provider === 'mock') { <p>{{ i18n.text(catalog()?.test_notice ?? 'ai.mockNotice') }}</p> }
          @if (unavailableKey()) { <p class="results-unavailable" role="status">{{ i18n.text(unavailableKey()!) }} <button type="button" class="secondary" [disabled]="checking() || locked()" (click)="refresh()">{{ i18n.text('ai.check') }}</button></p> }
        @if (pending() && !timedOut() && !presentationJob()) {
          <p role="status">{{ i18n.text('ai.wait', { seconds: catalog()?.timeout_seconds ?? 120 }) }}</p>
        }
        @if (timedOut()) {
          <p class="error" role="alert">{{ i18n.text('ai.status.timeout') }}</p>
          <button class="secondary" [disabled]="checking() || locked()" (click)="refresh()">{{ i18n.text('ai.check') }}</button>
        }
        @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
        @if (latest(); as job) {
          @if (!['queued', 'processing', 'completed'].includes(job.state)) {
            <p class="error" role="alert">{{ i18n.notices(job.messages) }}</p>
          }
        }
        </div>
        <div class="results-content">
          @for (result of selected() ? [selected()!] : []; track result.id) {
            <div class="photo-stage"><img [src]="api.aiUrl(result.id, 'preview')" [alt]="i18n.text('ai.result')"></div>
          }
          <aside class="saved-photos" aria-labelledby="ai-saved-title">
            <div class="saved-heading"><h2 id="ai-saved-title">{{ i18n.text('ai.gallery.saved') }}</h2><p>{{ i18n.text('ai.gallery.savedHint') }}</p></div>
            <div class="saved-photo-list" role="group" [attr.aria-label]="i18n.text('ai.results')">
            @for (job of results(); track job.id) {
              <button type="button" class="saved-photo" [disabled]="locked()" [attr.aria-pressed]="selectedId() === job.id"
                      [attr.aria-label]="i18n.text('ai.gallery.versionLabel', { number: $index + 1, theme: jobName(job) })"
                      (click)="selectedId.set(job.id)">
                <span class="version-preview" aria-hidden="true">
                  @if (!failedThumbnails().has(job.id)) { <img [src]="api.aiUrl(job.id, 'preview')" alt="" (error)="thumbnailFailed(job.id)"> }
                  @else { <span>{{ i18n.number($index + 1) }}</span> }
                </span>
                <span class="version-description"><span class="version-number">{{ i18n.text('ai.gallery.photoNumber', { number: $index + 1 }) }}</span><strong>{{ jobName(job) }}</strong></span>
                @if (selectedId() === job.id) { <span class="version-selected"><span aria-hidden="true">✓</span><span>{{ i18n.text('ai.lookbook.selected') }}</span></span> }
              </button>
            }
            </div>
          </aside>
        </div>
        @for (result of selected() ? [selected()!] : []; track result.id) {
          <div class="actions result-actions" role="group" [attr.aria-label]="i18n.text('ai.gallery.delivery')">
            <a class="primary icon-action" [href]="api.aiUrl(result.id, 'download')" download="photo-booth-ai.jpg"><span class="action-icon download-icon" aria-hidden="true"></span>{{ i18n.text('studio.download') }}</a>
            <app-phone-download [assetId]="result.id" kind="effect" [label]="i18n.text('ai.result')" [disabled]="sessionBusy()" />
            <app-photo-print [assetId]="result.id" kind="effect" [disabled]="sessionBusy()" />
          </div>
        }
      </section>
    }
    @if (mode() === 'themes') {
      @for (job of presentationJob() ? [presentationJob()!] : []; track job.id) {
        @defer (on immediate) {
        <app-ai-colour-room [job]="job" [theme]="jobName(job)"
          [originalUrl]="api.photoUrl(photo(), 'preview', 'single')" [resultUrl]="api.aiUrl(job.id, 'preview')"
          [originalRatio]="photo().width / photo().height"
          [timeoutSeconds]="catalog()?.timeout_seconds ?? 120" [timedOut]="timedOut()"
          [testMode]="!!catalog()?.test_mode" [photoSource]="photo().source"
          [problem]="error()" [checking]="checking()" (back)="classic()"
          (done)="finishPresentation()" (retry)="refresh()" />
        } @placeholder { <p role="status">{{ i18n.text('ai.wait', { seconds: catalog()?.timeout_seconds ?? 120 }) }}</p> }
          @error {
            <p role="alert">{{ i18n.text('ai.status.unavailable') }}</p>
            <button class="secondary" (click)="classic()">{{ i18n.text('ai.room.classic') }}</button>
          }
      }
    }
  `,
})
export class AIPhotography implements OnInit, OnDestroy {
  protected readonly api = inject(Api);
  protected readonly i18n = inject(I18n);
  readonly photo = input.required<PhotoFile>();
  readonly sessionBusy = input(false);
  readonly catalog = signal<AICatalog | null>(null);
  readonly mode = signal<'choice' | 'classic' | 'consent' | 'themes'>('choice');
  readonly consented = signal(false);
  readonly themeId = signal('');
  readonly format = signal<'auto' | '3:2' | '2:3'>('auto');
  readonly year = signal(1970);
  readonly jobs = signal<AIJob[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly sending = signal(false);
  readonly checking = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly timedOut = signal(false);
  private readonly catalogFailed = signal(false);
  private readonly presentationId = signal<string | null>(null);
  readonly presentationJob = computed(() => this.jobs().find(job => job.id === this.presentationId()));
  readonly results = computed(() => this.jobs().filter(job => job.state === 'completed'));
  readonly savedPreviews = computed(() => this.results().slice(-3).map(job => ({ id: job.id, src: this.api.aiUrl(job.id, 'preview') })));
  readonly galleryRequested = signal(false);
  readonly showLookbook = computed(() => this.mode() === 'themes' && (!this.results().length || this.galleryRequested()));
  readonly selected = computed(() => this.results().find(job => job.id === this.selectedId()));
  readonly selectedNumber = computed(() => this.results().findIndex(job => job.id === this.selectedId()) + 1);
  readonly failedThumbnails = signal(new Set<string>());
  readonly latest = computed(() => this.jobs().at(-1));
  readonly lookbookProblem = computed(() => {
    if (this.error()) return this.error();
    const job = this.latest();
    return job && !['queued', 'processing', 'completed'].includes(job.state) ? job.messages : null;
  });
  readonly pending = computed(() => this.jobs().some(job => ['queued', 'processing'].includes(job.state)));
  readonly unavailableKey = computed(() => {
    const catalog = this.catalog();
    if (this.catalogFailed()) return 'ai.entry.checkFailed';
    if (!catalog) return 'ai.entry.checking';
    if (catalog.reason === 'testLimit') return 'developer.liveLimit';
    if (catalog.reason === 'limit') return catalog.remaining <= 0 ? 'ai.entry.sessionLimit' : 'ai.entry.dailyLimit';
    if (!catalog.enabled) return ['noKey', 'offline', 'singleOnly'].includes(catalog.reason) ? `ai.${catalog.reason}` : 'ai.status.unavailable';
    return catalog.themes.length ? null : 'ai.entry.noThemes';
  });
  readonly canOpen = computed(() => (!!this.catalog()?.enabled && !this.unavailableKey()) || this.jobs().length > 0);
  readonly canChooseTheme = computed(() => this.consented() && !!this.catalog()?.enabled && !!this.catalog()?.themes.length
    && (!!this.catalog()?.test_unlimited || ((this.catalog()?.remaining ?? 0) > 0 && (this.catalog()?.daily_remaining ?? 0) > 0))
    && !this.checking() && !this.pending() && !this.sending() && !this.locked());
  readonly canGenerate = computed(() => this.canChooseTheme()
    && !!this.catalog()?.themes.some(theme => theme.id === this.themeId()) && this.validYear());
  private readonly studio = viewChild(CreativeStudio);
  readonly finalImage = computed(() => {
    if (this.mode() === 'classic') return this.studio()?.display() ?? null;
    const result = this.selected();
    if (this.mode() === 'themes' && result?.state === 'completed') return { id: result.id, kind: 'effect' as const };
    return { id: this.photo().id, kind: 'original' as const };
  });
  private readonly print = viewChild(PhotoPrintAction);
  private readonly phone = viewChild(PhoneDownloadAction);
  private readonly resultHeading = viewChild<ElementRef<HTMLElement>>('resultHeading');
  readonly printing = computed(() => !!(this.studio()?.printing() || this.print()?.pending()));
  readonly sharing = computed(() => !!(this.studio()?.sharing() || this.phone()?.pending()));
  readonly locked = computed(() => this.sessionBusy() || this.printing() || this.sharing());
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private requestId?: string;
  private requestOptions?: string;
  private handoffTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void { void this.refresh(); }

  async refresh(): Promise<void> {
    if (this.checking() || this.destroyed) return;
    this.checking.set(true);
    try {
      const catalog = await this.api.aiCatalog(this.photo());
      if (this.destroyed) return;
      const previous = this.catalog();
      if (previous && (previous.provider !== catalog.provider || previous.consent_version !== catalog.consent_version)) {
        this.consented.set(false);
        if (this.mode() !== 'classic' && this.mode() !== 'choice') this.mode.set('consent');
      }
      if (catalog.jobs.some(job => !this.jobs().some(previous => previous.id === job.id))) this.requestId = undefined;
      this.catalog.set(catalog);
      if (!previous) this.year.set(catalog.jobs.filter(job => job.year != null).at(-1)?.year
        ?? catalog.themes.find(theme => theme.id === 'time-machine')?.year_selection?.default ?? 1970);
      this.catalogFailed.set(false);
      this.jobs.set(catalog.jobs);
      this.timedOut.set(false);
      if (!catalog.themes.some(theme => theme.id === this.themeId())) this.themeId.set('');
      if (!this.selectedId()) this.selectedId.set(this.results().at(-1)?.id ?? null);
      this.watch();
    } catch {
      if (!this.destroyed) {
        this.catalogFailed.set(true);
        this.catalog.update(value => value ? { ...value, enabled: false, reason: 'offline' } : null);
      }
    } finally {
      this.checking.set(false);
    }
  }

  open(): void {
    if (!this.locked() && this.canOpen()) {
      this.mode.set(this.consented() ? 'themes' : 'consent');
      if (this.mode() === 'themes') this.presentPending();
    }
  }
  choose(): void { if (!this.locked()) { this.presentationId.set(null); this.mode.set('choice'); } }
  openClassic(): void { if (!this.locked()) this.mode.set('classic'); }
  continue(): void {
    if (this.consented() && !this.locked()) { this.mode.set('themes'); this.presentPending(); }
  }
  openLookbook(): void { if (this.canChooseTheme()) this.galleryRequested.set(true); }
  thumbnailFailed(id: string): void { this.failedThumbnails.update(previous => new Set(previous).add(id)); }
  private presentPending(): void {
    this.presentationId.set(this.jobs().find(job => ['queued', 'processing'].includes(job.state))?.id ?? null);
  }
  finishPresentation(): void {
    const completed = this.presentationJob()?.state === 'completed';
    this.presentationId.set(null);
    if (completed) {
      this.galleryRequested.set(false);
      clearTimeout(this.handoffTimer);
      this.handoffTimer = setTimeout(() => {
        const heading = this.resultHeading()?.nativeElement;
        heading?.focus({ preventScroll: true });
        heading?.scrollIntoView({ block: 'start' });
      }, 0);
    }
  }
  classic(): void {
    if (this.locked()) return;
    this.studio()?.selectOriginal();
    this.presentationId.set(null);
    this.mode.set('classic');
  }
  themeName(id: string): string {
    return this.catalog()?.themes.find(theme => theme.id === id)?.names[this.i18n.locale()] ?? id;
  }
  jobName(job: AIJob): string {
    const name = this.themeName(job.theme_id);
    return job.year == null ? name : `${name} · ${job.year}`;
  }
  private validYear(): boolean {
    if (this.themeId() !== 'time-machine') return true;
    const range = this.catalog()?.themes.find(theme => theme.id === this.themeId())?.year_selection;
    return !!range && Number.isInteger(this.year()) && this.year() >= range.min && this.year() <= range.max;
  }

  async generate(): Promise<void> {
    if (!this.canGenerate()) return;
    this.sending.set(true);
    this.error.set(null);
    this.timedOut.set(false);
    const year = this.themeId() === 'time-machine' ? this.year() : undefined;
    const options = JSON.stringify([this.themeId(), this.format(), year, this.catalog()!.provider, this.catalog()!.consent_version]);
    if (this.requestOptions !== options) { this.requestId = undefined; this.requestOptions = options; }
    this.requestId ??= crypto.randomUUID();
    try {
      const job = await this.api.generateAI(this.photo(), this.themeId(), this.requestId,
        this.catalog()!.consent_version, this.format(), this.catalog()!.provider, year);
      this.requestId = undefined;
      if (this.destroyed) return;
      const existing = this.jobs().some(previous => previous.id === job.id);
      this.jobs.update(jobs => [...jobs.filter(previous => previous.id !== job.id), job]);
      this.presentationId.set(job.id);
      if (!existing) this.catalog.update(value => value ? { ...value, remaining: Math.max(0, value.remaining - 1) } : value);
      this.watch();
    } catch (error) {
      const errors = message(error, 'ai.status.failed');
      this.error.set(errors);
      if (errors.some(error => error.key === 'ai.status.consent')) await this.refresh();
    } finally {
      this.sending.set(false);
    }
  }

  private watch(): void {
    clearTimeout(this.timer);
    const job = this.jobs().find(job => ['queued', 'processing'].includes(job.state));
    if (!job || this.destroyed) return;
    if (Date.now() >= new Date(job.deadline_at).getTime() + 2000) {
      this.timedOut.set(true);
      return;
    }
    this.timer = setTimeout(() => void this.poll(job.id), 1000);
  }

  private async poll(id: string): Promise<void> {
    try {
      const job = await this.api.aiStatus(id);
      if (this.destroyed) return;
      this.error.set(null);
      this.jobs.update(jobs => jobs.map(previous => previous.id === id ? job : previous));
      if (job.state === 'completed') this.selectedId.set(job.id);
      if (!['queued', 'processing'].includes(job.state)) { await this.refresh(); return; }
    } catch (error) {
      if (!this.destroyed) this.error.set(message(error, 'ai.status.unavailable'));
    }
    this.watch();
  }

  ngOnDestroy(): void { this.destroyed = true; clearTimeout(this.timer); clearTimeout(this.handoffTimer); }
}
