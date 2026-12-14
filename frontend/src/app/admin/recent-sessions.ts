import { DOCUMENT } from '@angular/common';
import { Component, computed, ElementRef, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { message } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { ReportIcon } from './report-icon';
import { OutcomeState, ReportFilters, ReportPeriod, SessionDetail, SessionHistoryRow, SessionReport, SessionReportApi, ThemeLabel } from './session-report-api';

@Component({
  selector: 'app-recent-sessions',
  imports: [FormsModule, ReportIcon],
  templateUrl: './recent-sessions.html',
  styleUrl: './recent-sessions.css',
})
export class RecentSessions implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(SessionReportApi);
  private readonly document = inject(DOCUMENT);
  readonly report = signal<SessionReport | null>(null);
  readonly detail = signal<SessionDetail | null>(null);
  readonly loading = signal(false);
  readonly detailLoading = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly detailError = signal<UiMessage[] | null>(null);
  readonly copied = signal(false);
  readonly copyFailed = signal(false);
  readonly periods: ReportPeriod[] = ['today', 'yesterday', 'last7', 'last30', 'month', 'all', 'custom'];
  readonly statuses = ['all', 'active', 'completed', 'canceled', 'expired'] as const;
  readonly pageSizes = [5, 10, 25, 50];
  readonly outcomeNames = ['photography', 'ai', 'printing', 'qr', 'cloud'] as const;
  readonly filters = signal<ReportFilters>({ period: 'today', q: '', status: 'all', experience: 'all', page: 1, page_size: 5 });
  period: ReportPeriod = 'today';
  fromDate = '';
  toDate = '';
  search = '';
  readonly dateError = signal(false);
  readonly searchError = signal(false);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('detailsDialog');
  private timer?: ReturnType<typeof setInterval>;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private detailRevision = 0;
  private selectedId: string | null = null;
  private stopped = false;
  readonly firstRecord = computed(() => {
    const page = this.report()?.history;
    return page?.total ? (page.page - 1) * page.page_size + 1 : 0;
  });
  readonly lastRecord = computed(() => {
    const page = this.report()?.history;
    return page ? Math.min(page.page * page.page_size, page.total) : 0;
  });
  readonly pageNumbers = computed(() => {
    const history = this.report()?.history;
    if (!history) return [];
    const candidates = new Set([1, history.pages, history.page - 1, history.page, history.page + 1]);
    if (history.page <= 3) { candidates.add(2); candidates.add(3); }
    if (history.page >= history.pages - 2) { candidates.add(history.pages - 1); candidates.add(history.pages - 2); }
    const pages = [...candidates].filter(n => n >= 1 && n <= history.pages).sort((a, b) => a - b);
    return pages.flatMap((n, index) => index && n - pages[index - 1] > 1 ? [0, n] : [n]);
  });
  readonly chartTop = computed(() => {
    const max = this.report()?.peak_count ?? 0;
    if (max < 4) return 4;
    const step = 10 ** Math.floor(Math.log10(max / 4));
    return Math.ceil(max * 1.15 / (4 * step)) * 4 * step;
  });
  readonly chartTicks = computed(() => Array.from({ length: 5 }, (_, n) => this.chartTop() * n / 4));
  readonly visibleHours = computed(() => {
    const hours = this.report()?.hourly ?? [];
    const active = hours.filter(bucket => bucket.sessions > 0);
    if (!active.length) return hours;
    const first = active[0].hour, last = active[active.length - 1].hour;
    return hours.filter(bucket => bucket.hour >= (first === last ? Math.max(0, first - 1) : first)
      && bucket.hour <= (first === last ? Math.min(23, last + 1) : last));
  });
  readonly chartWidth = computed(() => Math.max(520, this.visibleHours().length * 36.75 + 78));
  readonly chartMinimum = computed(() => Math.max(280, this.visibleHours().length * 26 + 60));
  readonly barWidth = computed(() => Math.min(48, (this.chartWidth() - 78) / Math.max(1, this.visibleHours().length) * .65));

  ngOnInit(): void {
    void this.refresh();
    this.timer = setInterval(() => {
      if (!this.document.hidden && !this.loading()) {
        void this.refresh();
        if (this.selectedId && !this.detailLoading()) void this.loadDetail(this.selectedId);
      }
    }, 30000);
  }

  ngOnDestroy(): void {
    this.stopped = true; this.revision++; this.detailRevision++;
    clearInterval(this.timer); clearTimeout(this.searchTimer);
  }

  text(key: string, params?: Record<string, number | string>): string { return this.i18n.text('admin.sessions.' + key, params); }

  async refresh(): Promise<void> {
    const revision = ++this.revision;
    this.loading.set(true);
    try {
      const data = await this.api.report(this.filters());
      if (this.stopped || revision !== this.revision) return;
      this.report.set(data); this.error.set(null);
      this.filters.update(current => ({ ...current, page: data.history.page }));
    } catch (error) {
      if (!this.stopped && revision === this.revision) this.error.set(message(error, 'admin.sessions.loadFailed'));
    } finally {
      if (!this.stopped && revision === this.revision) this.loading.set(false);
    }
  }

  setFilters(update: Partial<ReportFilters>): void {
    this.filters.update(current => ({ ...current, page: 1, ...update }));
    void this.refresh();
  }

  changePeriod(period: ReportPeriod): void {
    this.period = period; this.dateError.set(false);
    if (period === 'custom') {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: this.report()?.timezone ?? 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      this.fromDate ||= today; this.toDate ||= today;
      return;
    }
    this.setFilters({ period, from_date: undefined, to_date: undefined });
  }

  applyDates(): void {
    const invalid = !/^\d{4}-\d{2}-\d{2}$/.test(this.fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(this.toDate) || this.fromDate > this.toDate;
    this.dateError.set(invalid);
    if (!invalid) this.setFilters({ period: 'custom', from_date: this.fromDate, to_date: this.toDate });
  }

  searchChanged(value: string): void {
    this.search = value; clearTimeout(this.searchTimer);
    const invalid = !/^[0-9a-fA-F-]{0,36}$/.test(value.trim());
    this.searchError.set(invalid);
    if (!invalid) this.searchTimer = setTimeout(() => this.setFilters({ q: value.trim() }), 300);
  }

  goToPage(page: number): void {
    const history = this.report()?.history;
    if (!history || page < 1 || page > history.pages || page === history.page) return;
    this.setFilters({ page });
  }

  theme(label: ThemeLabel): string {
    const parts = label.parts.map(part => part.key ? this.i18n.text(part.key) : (this.i18n.locale() === 'tr' ? part.tr : part.en)).filter(Boolean);
    if (label.year) parts.push(String(label.year));
    return parts.join(' · ') || this.text('unavailable');
  }

  format(value: string, kind: 'time' | 'date' | 'full' | 'updated', timezone?: string): string {
    const zone = timezone ?? this.report()?.timezone ?? 'Europe/Istanbul';
    const locale = this.i18n.locale() === 'tr' ? 'tr-TR' : 'en-GB';
    const time = new Intl.DateTimeFormat(locale, { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', ...(kind === 'full' || kind === 'updated' ? { second: '2-digit' } : {}) }).format(new Date(value));
    if (kind === 'time' || kind === 'updated') return time;
    const date = new Intl.DateTimeFormat(locale, { timeZone: zone, day: 'numeric', month: kind === 'full' ? 'long' : 'short', ...(kind === 'full' ? { year: 'numeric' } : {}) }).format(new Date(value));
    return kind === 'full' ? `${date} · ${time}` : date;
  }

  duration(data: SessionDetail): string {
    const seconds = data.duration_seconds;
    const value = seconds >= 3600
      ? this.text('durationHours', { hours: Math.floor(seconds / 3600), minutes: Math.floor(seconds % 3600 / 60) })
      : this.text('durationMinutes', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
    return data.duration_is_limit ? this.text('durationLimit', { duration: value }) : value;
  }

  hourLabel(hour: number): string { return String(hour).padStart(2, '0'); }
  interval(hour: number): string { return `${this.hourLabel(hour)}:00–${this.hourLabel((hour + 1) % 24)}:00`; }
  peakLabel(): string { return this.report()?.peak_hours.map(hour => this.interval(hour)).join(' · ') ?? ''; }
  barY(count: number): number { return 232 - count / this.chartTop() * 184; }
  barX(hour: number): number { return 54 + (hour - (this.visibleHours()[0]?.hour ?? 0)) * (this.chartWidth() - 78) / Math.max(1, this.visibleHours().length); }
  singlePercent(): number { const summary = this.report()?.summary; return summary?.captures ? summary.single_captures / summary.captures * 100 : 0; }
  outcomeTone(state: OutcomeState): string {
    return ['successful', 'job_submitted', 'link_created'].includes(state) ? 'success'
      : state === 'failed' || state === 'canceled' ? 'danger'
      : ['pending', 'mixed', 'unknown'].includes(state) ? 'warning' : 'muted';
  }
  outcomeCounts(counts: Record<string, number>): string {
    return Object.entries(counts).map(([state, count]) => this.text('outcomeCount', { count, state: this.text('jobState.' + state) })).join(' · ');
  }
  async openDetails(row: SessionHistoryRow): Promise<void> {
    this.selectedId = row.id; this.detail.set(null); this.detailError.set(null); this.copied.set(false); this.copyFailed.set(false);
    if (!this.dialog().nativeElement.open) this.dialog().nativeElement.showModal();
    await this.loadDetail(row.id);
  }
  private async loadDetail(id: string): Promise<void> {
    const revision = ++this.detailRevision;
    this.detailLoading.set(true);
    try {
      const data = await this.api.detail(id);
      if (!this.stopped && this.selectedId === id && revision === this.detailRevision) { this.detail.set(data); this.detailError.set(null); }
    } catch (error) {
      if (!this.stopped && revision === this.detailRevision) this.detailError.set(message(error, 'admin.sessions.detailFailed'));
    } finally { if (!this.stopped && revision === this.detailRevision) this.detailLoading.set(false); }
  }
  retryDetail(): void { if (this.selectedId) void this.loadDetail(this.selectedId); }
  closeDetails(): void { this.dialog().nativeElement.close(); this.onDetailClosed(); }
  onDetailClosed(): void { this.selectedId = null; this.detailRevision++; this.detailLoading.set(false); this.detail.set(null); }
  async copyId(): Promise<void> {
    try { await this.document.defaultView!.navigator.clipboard.writeText(this.detail()!.id); this.copied.set(true); this.copyFailed.set(false); }
    catch { this.copyFailed.set(true); }
  }
}
