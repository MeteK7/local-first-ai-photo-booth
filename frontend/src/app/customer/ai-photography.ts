import { Component, computed, inject, input, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AICatalog, AIJob, Api, message, PhotoFile } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { CreativeStudio } from './creative-studio';
import { PhoneDownloadAction } from './phone-download';
import { PhotoPrintAction } from './photo-print';

@Component({
  selector: 'app-ai-photography',
  imports: [FormsModule, CreativeStudio, PhoneDownloadAction, PhotoPrintAction],
  styles: [`
    [hidden] { display: none !important; }
    .ai-panel { margin-block: 1.5rem; }
    .ai-themes { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 1rem; margin-block: 1rem; }
    .ai-theme { display: grid; gap: .5rem; padding: .65rem; }
    .ai-theme img { width: 100%; aspect-ratio: 3 / 2; border-radius: .5rem; }
    .ai-theme[aria-pressed="true"] { outline: 3px solid var(--accent, #bba9ff); }
    .ai-consent { display: flex; align-items: start; gap: .75rem; margin-block: 1.5rem; }
    .ai-consent input { flex-shrink: 0; width: 1.4rem; height: 1.4rem; }
    select { max-width: 100%; padding: .75rem; margin: .5rem; }
  `],
  template: `
    <nav class="actions ai-preview" [attr.aria-label]="i18n.text('ai.choice')">
      <button class="secondary" [attr.aria-pressed]="mode() === 'classic'" [disabled]="locked()"
              (click)="classic()">{{ i18n.text('ai.classic') }}</button>
      <button class="secondary" [attr.aria-pressed]="mode() !== 'classic'"
              [disabled]="locked() || !canOpen()" (click)="open()">{{ i18n.text('ai.title') }}</button>
    </nav>
    @if (!catalog()?.enabled) {
      <p role="status">{{ i18n.text('ai.' + (catalog()?.reason ?? 'noKey')) }}</p>
      <button class="secondary" [disabled]="checking()" (click)="refresh()">{{ i18n.text('ai.check') }}</button>
    }
    <app-creative-studio [photo]="photo()" [sessionBusy]="sessionBusy()" [hidden]="mode() !== 'classic'" />
    @if (mode() === 'consent') {
      <section class="ai-panel" aria-labelledby="ai-consent-title">
        <h2 id="ai-consent-title">{{ i18n.text('ai.consentTitle') }}</h2>
        <img [src]="api.photoUrl(photo(), 'preview', 'single')" [alt]="i18n.text('common.original')" style="max-width: 240px; width: 100%">
        @if (catalog()?.provider === 'mock') { <p>{{ i18n.text('ai.mockNotice') }}</p> }
        @else { <p>{{ i18n.text('ai.consentText') }}</p> }
        <label class="ai-consent"><input type="checkbox" [ngModel]="consented()" (ngModelChange)="consented.set($event)">
          <span>{{ i18n.text(catalog()?.provider === 'mock' ? 'ai.mockNotice' : 'ai.consentCheck') }}</span>
        </label>
        <div class="actions">
          <button class="primary" [disabled]="!consented() || locked()" (click)="continue()">{{ i18n.text('ai.continue') }}</button>
          <button class="secondary" (click)="classic()">{{ i18n.text('ai.original') }}</button>
        </div>
      </section>
    }
    @if (mode() === 'themes') {
      <section class="ai-panel" aria-labelledby="ai-themes-title">
        <h2 id="ai-themes-title">{{ i18n.text('ai.themes') }}</h2>
        @if (catalog()?.provider === 'mock') { <p>{{ i18n.text('ai.mockNotice') }}</p> }
        <div class="ai-themes" role="group" [attr.aria-label]="i18n.text('ai.themes')">
          @for (theme of catalog()?.themes ?? []; track theme.id) {
            <button class="secondary ai-theme" [attr.aria-pressed]="themeId() === theme.id"
                    [disabled]="locked() || pending() || sending()" (click)="themeId.set(theme.id)">
              <img [src]="theme.thumbnail" alt=""><span>{{ theme.names[i18n.locale()] }}</span>
            </button>
          }
        </div>
        <label>{{ i18n.text('ai.format') }}
          <select [ngModel]="format()" (ngModelChange)="format.set($event)" [disabled]="locked() || pending() || sending()">
            <option value="auto">{{ i18n.text('ai.auto') }}</option>
            <option value="3:2">{{ i18n.text('ai.landscape') }}</option>
            <option value="2:3">{{ i18n.text('ai.portrait') }}</option>
          </select>
        </label>
        <p>{{ i18n.text('ai.remaining', { count: catalog()?.remaining ?? 0 }) }}</p>
        <div class="actions">
          <button class="primary" [disabled]="!canGenerate()" (click)="generate()">
            {{ i18n.text(jobs().length ? 'ai.regenerate' : 'ai.generate') }}
          </button>
          <button class="secondary" [disabled]="locked()" (click)="classic()">{{ i18n.text('ai.original') }}</button>
        </div>
        @if (pending() && !timedOut()) {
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
        @if (results().length) {
          <div class="actions" role="group" [attr.aria-label]="i18n.text('ai.results')">
            @for (job of results(); track job.id) {
              <button class="secondary" [disabled]="locked()" [attr.aria-pressed]="selectedId() === job.id"
                      (click)="selectedId.set(job.id)">{{ themeName(job.theme_id) }} · {{ i18n.number($index + 1) }}</button>
            }
          </div>
        }
        @for (result of selected() ? [selected()!] : []; track result.id) {
          <h3>{{ i18n.text('ai.result') }}</h3>
          <div class="photo-stage"><img [src]="api.aiUrl(result.id, 'preview')" [alt]="i18n.text('ai.result')"></div>
          <div class="actions result-actions">
            <a class="primary" [href]="api.aiUrl(result.id, 'download')" download="photo-booth-ai.jpg">{{ i18n.text('studio.download') }}</a>
            <app-phone-download [assetId]="result.id" kind="effect" [label]="i18n.text('ai.result')" [disabled]="sessionBusy()" />
            <app-photo-print [assetId]="result.id" kind="effect" [disabled]="sessionBusy()" />
          </div>
        }
      </section>
    }
  `,
})
export class AIPhotography implements OnInit, OnDestroy {
  protected readonly api = inject(Api);
  protected readonly i18n = inject(I18n);
  readonly photo = input.required<PhotoFile>();
  readonly sessionBusy = input(false);
  readonly catalog = signal<AICatalog | null>(null);
  readonly mode = signal<'classic' | 'consent' | 'themes'>('classic');
  readonly consented = signal(false);
  readonly themeId = signal('');
  readonly format = signal<'auto' | '3:2' | '2:3'>('auto');
  readonly jobs = signal<AIJob[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly sending = signal(false);
  readonly checking = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly timedOut = signal(false);
  readonly results = computed(() => this.jobs().filter(job => job.state === 'completed'));
  readonly selected = computed(() => this.results().find(job => job.id === this.selectedId()));
  readonly latest = computed(() => this.jobs().at(-1));
  readonly pending = computed(() => this.jobs().some(job => ['queued', 'processing'].includes(job.state)));
  readonly canOpen = computed(() => !!this.catalog()?.enabled || this.jobs().length > 0);
  readonly canGenerate = computed(() => this.consented() && !!this.themeId() && !!this.catalog()?.enabled
    && (this.catalog()?.remaining ?? 0) > 0 && (this.catalog()?.daily_remaining ?? 0) > 0
    && !this.checking() && !this.pending() && !this.sending() && !this.locked());
  private readonly studio = viewChild(CreativeStudio);
  private readonly print = viewChild(PhotoPrintAction);
  private readonly phone = viewChild(PhoneDownloadAction);
  readonly printing = computed(() => !!(this.studio()?.printing() || this.print()?.pending()));
  readonly sharing = computed(() => !!(this.studio()?.sharing() || this.phone()?.pending()));
  readonly locked = computed(() => this.sessionBusy() || this.printing() || this.sharing());
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private requestId?: string;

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
        if (this.mode() !== 'classic') this.mode.set('consent');
      }
      if (catalog.jobs.some(job => !this.jobs().some(previous => previous.id === job.id))) this.requestId = undefined;
      this.catalog.set(catalog);
      this.jobs.set(catalog.jobs);
      this.timedOut.set(false);
      if (!this.themeId()) this.themeId.set(catalog.themes[0]?.id ?? '');
      if (!this.selectedId()) this.selectedId.set(this.results().at(-1)?.id ?? null);
      this.watch();
    } catch {
      if (!this.destroyed) this.catalog.update(value => value ? { ...value, enabled: false, reason: 'offline' } : null);
    } finally {
      this.checking.set(false);
    }
  }

  open(): void {
    if (!this.locked() && this.canOpen()) this.mode.set(this.consented() ? 'themes' : 'consent');
  }
  continue(): void { if (this.consented() && !this.locked()) this.mode.set('themes'); }
  classic(): void {
    if (this.locked()) return;
    this.studio()?.selectOriginal();
    this.mode.set('classic');
  }
  themeName(id: string): string {
    return this.catalog()?.themes.find(theme => theme.id === id)?.names[this.i18n.locale()] ?? id;
  }

  async generate(): Promise<void> {
    if (!this.canGenerate()) return;
    this.sending.set(true);
    this.error.set(null);
    this.timedOut.set(false);
    this.requestId ??= crypto.randomUUID();
    try {
      const job = await this.api.generateAI(this.photo(), this.themeId(), this.requestId,
        this.catalog()!.consent_version, this.format(), this.catalog()!.provider);
      this.requestId = undefined;
      if (this.destroyed) return;
      const existing = this.jobs().some(previous => previous.id === job.id);
      this.jobs.update(jobs => [...jobs.filter(previous => previous.id !== job.id), job]);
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
      this.jobs.update(jobs => jobs.map(previous => previous.id === id ? job : previous));
      if (job.state === 'completed') this.selectedId.set(job.id);
      if (!['queued', 'processing'].includes(job.state)) { await this.refresh(); return; }
    } catch (error) {
      if (!this.destroyed) this.error.set(message(error, 'ai.status.unavailable'));
    }
    this.watch();
  }

  ngOnDestroy(): void { this.destroyed = true; clearTimeout(this.timer); }
}
