import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { Api, message, Overview } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { DeveloperSettings } from './developer-settings';
import { CameraSettings } from './camera-settings';
import { PrinterSettings } from './printer-settings';
import { QRDownloads } from './qr-downloads';
import { KioskControls } from './kiosk-controls';
import { KioskState } from '../shared/kiosk-state';
import { RecentSessions } from './recent-sessions';

@Component({
  selector: 'app-admin',
  imports: [DeveloperSettings, CameraSettings, PrinterSettings, QRDownloads, KioskControls, RecentSessions],
  template: `
    <section class="panel">
      <div class="section-header"><h1>{{ i18n.text('common.admin') }}</h1>
        @if (overview()) { <button type="button" class="secondary" (click)="logout()" [disabled]="busy()">{{ i18n.text('admin.signOut') }}</button> }
      </div>
      <app-kiosk-controls (unlocked)="ngOnInit()" />
      @if (loading()) { <p role="status">{{ i18n.text('admin.checking') }}</p> }
      @else if (overview(); as data) {
        <dl class="status-grid">
          <div><dt>{{ i18n.text('admin.database') }}</dt><dd>{{ i18n.text('admin.state.' + data.database, undefined, i18n.text('admin.state.unknown')) }}</dd></div>
          <div><dt>{{ i18n.text('admin.camera') }}</dt><dd>{{ i18n.text('admin.state.' + data.camera, undefined, i18n.text('admin.state.unknown')) }}</dd></div>
          <div><dt>{{ i18n.text('admin.signedIn') }}</dt><dd>{{ data.username }}</dd></div>
        </dl>
        <h2>{{ i18n.text('admin.storage') }}</h2><p class="storage">{{ data.storage }}</p>
        <app-camera-settings />
        @defer (on immediate) { <app-printer-settings /> }
        @defer (on immediate) { <app-qr-downloads /> }
        @defer (on immediate) { <app-developer-settings /> }
        <app-recent-sessions />
      } @else {
        <p>{{ i18n.text('kiosk.authenticate') }}</p>
      }
      @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
    </section>
  `,
})
export class Admin implements OnInit {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly kiosk = inject(KioskState);
  readonly overview = signal<Overview | null>(null);
  readonly error = signal<UiMessage[] | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.overview.set(await this.api.overview());
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 401)) {
        this.error.set(message(error, 'messages.adminCheck'));
      }
    } finally {
      this.loading.set(false);
    }
  }

  async logout(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.kiosk.lock();
      this.overview.set(null);
    } catch (error) {
      this.error.set(message(error, 'messages.logoutFailed'));
    } finally {
      this.busy.set(false);
    }
  }

}
