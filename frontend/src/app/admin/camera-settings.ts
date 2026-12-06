import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { Api, CameraMode, CameraStatus, message } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';

@Component({
  selector: 'app-camera-settings',
  styles: [`
    :host { display: grid; gap: 16px; border-block: 1px solid #74818b; margin-block: 24px; padding-block: 24px; }
    h2, p { margin: 0; } fieldset { display: grid; gap: 12px; margin: 0; padding: 16px; min-width: 0; }
    label { display: flex; align-items: flex-start; gap: 12px; min-height: 48px; cursor: pointer; }
    input { width: 24px; height: 24px; flex-shrink: 0; } small { display: block; margin-top: 4px; }
  `],
  template: `
    <h2>{{ i18n.text('admin.cameraSettings.title') }}</h2>
    @if (state(); as data) {
      <fieldset [disabled]="busy()">
        <legend>{{ i18n.text('admin.cameraSettings.selection') }}</legend>
        @for (mode of modes; track mode) {
          <label>
            <input type="radio" name="camera-mode" [value]="mode" [checked]="(pendingMode() ?? data.mode) === mode" (change)="select(mode)">
            <span><strong>{{ i18n.text('admin.cameraSettings.' + mode) }}</strong>
              <small>{{ i18n.text('admin.cameraSettings.' + mode + 'Description') }}</small></span>
          </label>
        }
      </fieldset>
      <div role="status" aria-live="polite">
        <p>{{ i18n.text('admin.cameraSettings.active') }}: <strong>{{ data.active_camera ? data.model : i18n.text('admin.cameraSettings.none') }}</strong>
          · {{ i18n.text('admin.state.' + data.state) }}</p>
        @if (data.mode === 'auto' && data.active_camera === 'logitech') {
          <p>{{ i18n.text('admin.cameraSettings.backup') }}</p>
        }
        @if (data.messages?.length) { <p>{{ i18n.notices(data.messages!) }}</p> }
        @if (data.state === 'unavailable' || data.state === 'blocked') {
          <p>{{ i18n.text('admin.cameraSettings.unavailable') }}</p>
        }
      </div>
    } @else { <p role="status">{{ i18n.text('admin.cameraSettings.checking') }}</p> }
    @if (saved()) { <p role="status">{{ i18n.text('admin.cameraSettings.saved') }}</p> }
    @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
  `,
})
export class CameraSettings implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  readonly modes: CameraMode[] = ['auto', 'nikon', 'logitech'];
  readonly state = signal<CameraStatus | null>(null);
  readonly busy = signal(false);
  readonly saved = signal(false);
  readonly pendingMode = signal<CameraMode | null>(null);
  readonly error = signal<UiMessage[] | null>(null);
  private timer?: ReturnType<typeof setInterval>;
  private refreshing = false;
  private stopped = false;
  private revision = 0;

  ngOnInit(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 3000);
  }

  ngOnDestroy(): void { this.stopped = true; clearInterval(this.timer); }

  private async refresh(): Promise<void> {
    if (this.busy() || this.refreshing || this.stopped) return;
    this.refreshing = true;
    const revision = this.revision;
    try {
      const data = await this.api.cameraSettings();
      if (!this.stopped && revision === this.revision) { this.state.set(data); this.error.set(null); }
    } catch (error) {
      if (!this.stopped && revision === this.revision) this.error.set(message(error, 'admin.cameraSettings.checkFailed'));
    } finally { this.refreshing = false; }
  }

  async select(mode: CameraMode): Promise<void> {
    if (this.busy() || mode === this.state()?.mode) return;
    this.busy.set(true); this.saved.set(false); this.error.set(null); this.pendingMode.set(mode); this.revision++;
    try {
      const data = await this.api.setCameraMode(mode);
      if (!this.stopped) { this.state.set(data); this.saved.set(true); }
    } catch (error) {
      if (!this.stopped) this.error.set(message(error, 'admin.cameraSettings.saveFailed'));
    } finally { this.pendingMode.set(null); this.busy.set(false); }
  }
}
