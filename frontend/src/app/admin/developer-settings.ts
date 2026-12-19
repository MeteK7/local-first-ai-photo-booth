import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, DeveloperAdmin, message } from '../shared/api';
import { DeveloperState } from '../shared/developer-state';
import { I18n, UiMessage } from '../shared/i18n';

@Component({
  selector: 'app-developer-settings', imports: [FormsModule],
  styles: [`:host { display: grid; gap: 16px; border-block: 1px solid #74818b; margin-block: 24px; padding-block: 24px; } h2, p { margin: 0; } label { display: flex; align-items: center; gap: 12px; min-height: 48px; } input[type=checkbox] { width: 24px; height: 24px; } select { font: inherit; min-height: 48px; max-width: 100%; padding: 8px; } .replay-preview { max-width: 280px; max-height: 320px; object-fit: contain; } .folder { overflow-wrap: anywhere; }`],
  template: `
    <h2>{{ i18n.text('developer.title') }}</h2>
    @if (state(); as data) {
      <label><input type="checkbox" [checked]="data.enabled" [disabled]="busy() || data.active_session" (change)="toggle($event)">{{ i18n.text('developer.enable') }}</label>
      <p>{{ i18n.text('developer.configuredMode') }}: <strong>{{ data.mode }}</strong> · {{ data.delay }} s · {{ data.outcome }}</p>
      @if (data.active_session) { <p>{{ i18n.text('developer.activeSession') }}</p> }
      @if (data.enabled && data.expires_at) { <p>{{ i18n.text('developer.expires', { time: i18n.date(data.expires_at, 'short') }) }}</p> }
      @if (data.pending_off) { <p>{{ i18n.text('developer.pendingOff') }}</p> }
      @if (data.mode === 'live' || data.allow_live) {
        <p>{{ i18n.text('developer.liveWarning', { count: data.live_daily_cap }) }}</p>
        <p>{{ i18n.text('developer.liveRemaining', { count: data.live_daily_remaining }) }}</p>
        <div class="actions"><button type="button" class="secondary" [disabled]="busy() || data.live_daily_remaining >= data.live_daily_cap" (click)="resetLiveQuota()">{{ i18n.text('developer.resetLiveQuota') }}</button></div>
        <p>{{ i18n.text('developer.resetLiveQuotaHelp') }}</p>
      }
      <label><input type="checkbox" [checked]="data.real_printing" [disabled]="busy() || !data.enabled || data.active_session" (change)="printing($event)">{{ i18n.text('developer.realPrinting') }}</label>
      <p class="folder">{{ i18n.text('developer.samplesFolder') }}: {{ data.samples_folder }}</p>
      <p class="folder">{{ i18n.text('developer.printsFolder') }}: {{ data.prints_folder }}</p>
      <h3>{{ i18n.text('developer.replaySet') }} · {{ data.replay_entries }}</h3>
      <p>{{ i18n.text('developer.explicitSave') }}</p>
      <label>{{ i18n.text('developer.chooseResult') }}<select [(ngModel)]="selected" [disabled]="busy()"><option value="">—</option>
        @for (result of data.replay_results; track result.id) { <option [value]="result.id">{{ result.theme }} · {{ result.model }} · {{ result.id }}</option> }
      </select></label>
      @if (selected) { <img class="replay-preview" [src]="'/api/admin/developer/results/' + selected + '/preview'" [alt]="i18n.text('ai.result')"> }
      <div class="actions"><button type="button" class="secondary" [disabled]="busy() || !selected" (click)="save()">{{ i18n.text('developer.saveReplay') }}</button>
        <button type="button" class="secondary" [disabled]="busy() || data.active_session || !data.replay_entries" (click)="clear()">{{ i18n.text('developer.clearReplay') }}</button></div>
    }
    @if (notice()) { <p role="status">{{ notice() }}</p> }
    @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
  `,
})
export class DeveloperSettings implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly developer = inject(DeveloperState);
  readonly state = signal<DeveloperAdmin | null>(null);
  readonly busy = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly notice = signal('');
  selected = '';
  private timer?: ReturnType<typeof setInterval>;
  ngOnInit(): void { void this.refresh(); this.timer = setInterval(() => { if (!this.busy()) void this.refresh(); }, 5000); }
  ngOnDestroy(): void { clearInterval(this.timer); }
  private async refresh(): Promise<void> {
    try { this.state.set(await this.api.developerAdmin()); } catch (error) { this.error.set(message(error, 'developer.unavailable')); }
  }
  toggle(event: Event): void { void this.update(() => this.api.setDeveloper((event.target as HTMLInputElement).checked)); }
  printing(event: Event): void { void this.update(() => this.api.setDeveloper(this.state()!.enabled, (event.target as HTMLInputElement).checked)); }
  save(): void { void this.update(() => this.api.saveReplay(this.selected)); }
  clear(): void { void this.update(() => this.api.clearReplay()); }
  resetLiveQuota(): void { void this.update(() => this.api.resetLiveTestQuota(), 'developer.liveQuotaReset'); }
  private async update(action: () => Promise<unknown>, notice = 'developer.saved'): Promise<void> {
    if (this.busy()) return; this.busy.set(true); this.error.set(null); this.notice.set('');
    try { await action(); this.notice.set(this.i18n.text(notice)); }
    catch (error) { this.error.set(message(error, 'developer.unavailable')); }
    finally { await this.refresh(); await this.developer.refresh(); this.busy.set(false); }
  }
}
