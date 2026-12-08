import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, PrintCrop, PrinterCapabilities, PrinterSelection } from '../shared/api';
import { I18n } from '../shared/i18n';

@Component({
  selector: 'app-printer-settings',
  imports: [FormsModule],
  styles: [`
    :host { display: grid; gap: 12px; border-bottom: 1px solid var(--line); padding-bottom: 24px; margin-bottom: 24px; }
    h2, p { margin: 0; }
    fieldset { display: grid; gap: 12px; margin: 0; padding: 16px; min-width: 0; }
    .options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 12px; }
    label { display: grid; align-content: start; gap: 6px; }
    select { min-height: 44px; min-width: 0; border: 1px solid var(--control-border); border-radius: 7px;
      background: #1c2635; color: inherit; padding: 8px; font: inherit; }
    button { justify-self: start; }
  `],
  template: `
    <h2>{{ text('title') }}</h2>
    @if (options(); as caps) {
      @if (selection(); as current) {
        <p>{{ printer() }} · {{ caps.paper }}</p>
        <fieldset [disabled]="busy()">
          <legend>{{ text('configuration') }}</legend>
          <div class="options">
            <label>{{ text('mode') }}
              <select #mode [ngModel]="current.mode" (change)="changeMode(mode)">
                <option value="bordered">{{ text('bordered') }}</option>
                <option value="borderless" [disabled]="!caps.borderless">{{ text('borderless') }}</option>
              </select>
            </label>
            @for (field of fields; track field) {
              <label>{{ text(field) }}
                <select #option [ngModel]="current[field] ?? ''" [disabled]="!caps[field].length"
                        (change)="changeDriverOption(field, option)">
                  <option value="">{{ text(caps[field].length ? 'driverDefault' : 'unavailable') }}</option>
                  @for (choice of caps[field]; track choice.id) {
                    <option [value]="choice.id">{{ choice.label }}</option>
                  }
                </select>
              </label>
            }
          </div>
          @if (!caps.borderless) { <p>{{ text('borderlessUnavailable') }}</p> }
          @if (current.mode === 'borderless') {
            <p>{{ text('cropHint') }}</p>
            <div class="options">
              @for (axis of cropAxes; track axis) {
                <label>{{ text(axis) }}
                  <select #crop [value]="current[axis]" (change)="setCrop(axis, crop.value)">
                    @for (position of cropPositions; track position) {
                      <option [value]="position">{{ text(axis + '_' + position) }}</option>
                    }
                  </select>
                </label>
              }
            </div>
            <p>{{ text(caps.native_profile ? 'nativeProfile' : 'driverExpansion') }}</p>
            <p>{{ text('stripHint') }}</p>
          }
          <button type="button" (click)="save()">{{ text('save') }}</button>
        </fieldset>
      }
    } @else if (busy()) {
      <p role="status">{{ text('checking') }}</p>
    } @else {
      <button type="button" class="secondary" (click)="ngOnInit()">{{ text('retry') }}</button>
    }
    @if (detail(); as status) { <p role="status">{{ status }}</p> }
    @if (error(); as issue) { <p class="error" role="alert">{{ issue }}</p> }
  `,
})
export class PrinterSettings implements OnInit {
  private readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  readonly fields = ['media', 'quality', 'resolution'] as const;
  readonly cropAxes = ['crop_x', 'crop_y'] as const;
  readonly cropPositions = ['start', 'center', 'end'] as const;
  readonly selection = signal<PrinterSelection | null>(null);
  readonly options = signal<PrinterCapabilities | null>(null);
  readonly printer = signal<string | null>(null);
  readonly busy = signal(false);
  readonly detail = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  text(key: string) { return this.i18n.text('admin.printerSettings.' + key); }

  async ngOnInit(): Promise<void> {
    await this.perform(async () => {
      const settings = await this.api.printerSettings();
      this.selection.set(settings.selection);
      this.options.set(settings.capabilities);
      this.printer.set(settings.printer);
      this.detail.set(settings.detail);
    });
  }

  async changeMode(control: HTMLSelectElement): Promise<void> {
    const current = this.selection();
    const mode = control.value;
    if (!current || (mode !== 'bordered' && mode !== 'borderless')) return;
    control.value = current.mode;
    await this.refresh({ ...current, mode, quality: null, resolution: null });
  }

  async changeDriverOption(field: typeof this.fields[number], control: HTMLSelectElement): Promise<void> {
    const current = this.selection();
    if (!current) return;
    const next = { ...current, [field]: control.value || null };
    control.value = current[field] ?? '';
    if (field === 'media') next.quality = null;
    if (field !== 'resolution') next.resolution = null;
    await this.refresh(next);
  }

  setCrop(axis: typeof this.cropAxes[number], value: string): void {
    if (!this.cropPositions.includes(value as PrintCrop)) return;
    this.selection.update(current => current && { ...current, [axis]: value as PrintCrop });
    this.detail.set(null);
  }

  async save(): Promise<void> {
    const selection = this.selection();
    if (!selection) return;
    await this.perform(async () => {
      this.selection.set(await this.api.savePrinterSettings(selection));
      this.detail.set(this.text('saved'));
    });
  }

  private async refresh(selection: PrinterSelection): Promise<void> {
    await this.perform(async () => {
      this.options.set(await this.api.printerOptions(selection));
      this.selection.set(selection);
    });
  }

  private async perform(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.detail.set(null);
    try {
      await action();
    } catch (error) {
      const detail = error instanceof HttpErrorResponse ? error.error?.detail : null;
      this.error.set(typeof detail === 'string' ? detail : this.text('failed'));
    } finally {
      this.busy.set(false);
    }
  }
}
