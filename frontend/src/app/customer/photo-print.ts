import { Component, computed, inject, input, OnDestroy, OnInit, signal } from '@angular/core';
import { Api, message, PhotoResultKind, PrintJob } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';

@Component({
  selector: 'app-photo-print',
  styles: [`
    :host { display: contents; }
    .print-copies { display: inline-flex; align-items: center; gap: .5rem; }
    .print-copies select { min-height: 44px; padding: 6px 10px; font: inherit; }
    .print-confirmation { flex-basis: 100%; min-width: 0; }
    .print-confirmation p { margin-block: 0 10px; }
    .print-confirmation button + button { margin-inline-start: 8px; }
  `],
  template: `
    @if (!job() || repeatable()) {
      <label class="print-copies">
        {{ i18n.text('print.copies') }}
        <select #quantity [value]="copies()" [disabled]="disabled() || pending() || !!confirmation()"
                (change)="copies.set(+quantity.value)">
          @for (number of quantities; track number) {
            <option [value]="number">{{ i18n.number(number) }}</option>
          }
        </select>
      </label>
    }
    @if ((!job() || job()?.state === 'failed' || repeatable()) && !confirmation()) {
      <button type="button" class="secondary icon-action" [disabled]="disabled() || pending()" (click)="requestPrint()">
        <span class="action-icon print-icon" aria-hidden="true"></span>
        <span>
          @if (sending()) { {{ i18n.text('print.sending') }} }
          @else { {{ i18n.text(repeatable() ? 'print.again' : job() ? 'print.retry' : 'print.action') }} }
        </span>
      </button>
    }
    @if (confirmation(); as previous) {
      <div class="print-confirmation" role="group" [attr.aria-label]="i18n.text('print.confirmTitle')">
        <p role="status">{{ i18n.text(previous.state === 'unknown' ? 'print.confirmUncertain' : 'print.confirmAgain',
          { count: i18n.number(copies()) }) }}</p>
        <button type="button" class="secondary" [disabled]="disabled() || pending()" (click)="print(previous)">
          {{ i18n.text(sending() ? 'print.sending' : 'print.confirmAction') }}
        </button>
        <button type="button" class="secondary" [disabled]="pending()" (click)="confirmation.set(null)">
          {{ i18n.text('print.keepOrder') }}
        </button>
      </div>
    }
    @if (job(); as status) {
      <p class="print-status" role="status">
        @if (status.copies && status.copies > 1) { {{ i18n.text('print.copies') }} {{ i18n.number(status.copies) }} · }
        {{ i18n.detail(status.messages, status.detail, 'messages.print.' + status.state) }}
      </p>
    }
    @if (error(); as errors) { <p class="print-status error" role="alert">{{ i18n.notices(errors) }}</p> }
  `,
})
export class PhotoPrintAction implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  readonly assetId = input.required<string>();
  readonly kind = input.required<PhotoResultKind>();
  readonly disabled = input(false);
  readonly job = signal<PrintJob | null>(null);
  readonly error = signal<UiMessage[] | null>(null);
  readonly pending = signal(true);
  readonly sending = signal(false);
  readonly quantities = Array.from({ length: 10 }, (_, index) => index + 1);
  readonly copies = signal(1);
  readonly confirmation = signal<PrintJob | null>(null);
  readonly repeatable = computed(() => this.job()?.state === 'sent' || this.job()?.state === 'unknown');
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  async ngOnInit(): Promise<void> {
    try {
      await this.refresh();
    } finally {
      this.pending.set(false);
    }
  }

  requestPrint(): void {
    if (this.pending() || this.disabled()) return;
    if (this.repeatable()) {
      this.confirmation.set(this.job());
      this.error.set(null);
    } else {
      void this.print();
    }
  }

  async print(previous?: PrintJob): Promise<void> {
    if (this.pending() || this.disabled()) return;
    this.pending.set(true);
    this.sending.set(true);
    this.error.set(null);
    try {
      this.job.set(await this.api.print(this.assetId(), this.kind(), this.copies(), previous));
      this.confirmation.set(null);
      this.copies.set(1);
      this.watch();
    } catch (error) {
      this.error.set(message(error, 'messages.printRequest'));
    } finally {
      this.pending.set(false);
      this.sending.set(false);
    }
  }

  private async refresh(): Promise<void> {
    try {
      this.job.set(await this.api.printStatus(this.assetId(), this.kind()));
      this.error.set(null);
    } catch {
      this.error.set([{ key: 'messages.printCheck' }]);
    }
    this.watch();
  }

  private watch(): void {
    const state = this.job()?.state;
    if (!this.destroyed && (state === 'queued' || state === 'submitting' || state === 'submitted')) {
      this.timer = setTimeout(() => void this.refresh(), 1800);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.timer);
  }
}
