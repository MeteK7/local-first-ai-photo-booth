import { Component, inject, Injectable, input, signal } from '@angular/core';
import { Api, DeveloperStatus, PhotoFile } from './api';
import { I18n } from './i18n';

@Injectable({ providedIn: 'root' })
export class DeveloperState {
  private readonly api = inject(Api);
  readonly status = signal<DeveloperStatus>({ enabled: false, expires_at: null, pending_off: false, mode: 'simulate' });
  readonly source = signal<PhotoFile['source']>(undefined);
  async refresh(): Promise<void> {
    try { this.status.set(await this.api.developerStatus()); } catch { /* Retain a visible test warning during a connection failure. */ }
  }
}

@Component({
  selector: 'app-test-mode-badge',
  styles: [`:host { display: contents; } .test-mode-badge { position: fixed; z-index: 1000; inset: 8px auto auto 50%; transform: translateX(-50%); padding: 6px 14px; border-radius: 6px; background: #ffd977; color: #242419; font: 650 18px/1.3 system-ui, sans-serif; box-shadow: 0 1px 8px #0004; white-space: nowrap; pointer-events: none; }`],
  template: `@if (enabled()) { <span class="test-mode-badge" role="status">{{ i18n.text('developer.badge') }}@if (source()) { · {{ i18n.text('developer.source.' + source()) }} }</span> }`,
})
export class TestModeBadge {
  protected readonly i18n = inject(I18n);
  readonly enabled = input(false);
  readonly source = input<PhotoFile['source']>(undefined);
}
