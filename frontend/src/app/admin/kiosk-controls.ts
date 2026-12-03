import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { I18n, UiMessage } from '../shared/i18n';
import { message } from '../shared/api';
import { KioskState } from '../shared/kiosk-state';

@Component({
  selector: 'app-kiosk-controls',
  imports: [FormsModule],
  styles: [`:host { display: block; margin: 24px 0; } section { border: 2px solid #80602c; border-radius: 12px; padding: 24px; } .kiosk-status { font-size: 1.3rem; font-weight: 700; }`],
  template: `
    <section aria-labelledby="kiosk-heading">
      <h2 id="kiosk-heading">{{ i18n.text('kiosk.title') }}</h2>
      <p class="kiosk-status" role="status">{{ i18n.text(!kiosk.status() ? 'kiosk.checking' : kiosk.status()!.locked ? 'kiosk.locked' : 'kiosk.unlocked') }}</p>
      <p>{{ i18n.text('kiosk.boundary') }}</p>
      @if (kiosk.status()?.enabled === false) { <p role="status">{{ i18n.text('kiosk.disabled') }}</p> }
      @if (kiosk.unavailable()) { <p role="alert">{{ i18n.text('kiosk.unavailable') }}</p> }
      @if (kiosk.status()?.locked !== false) {
        @if (!authenticating()) {
          <button class="primary" type="button" (click)="authenticating.set(true)">{{ i18n.text('kiosk.unlock') }}</button>
        } @else {
          <form class="login" (ngSubmit)="unlock()">
            <label for="kiosk-username">{{ i18n.text('admin.username') }}</label>
            <input id="kiosk-username" name="username" autocomplete="off" [(ngModel)]="username" required maxlength="64">
            <label for="kiosk-password">{{ i18n.text('admin.password') }}</label>
            <input id="kiosk-password" name="password" type="password" autocomplete="off" [(ngModel)]="password" required maxlength="256">
            <button class="primary" type="submit" [disabled]="busy() || !username || !password">{{ i18n.text(busy() ? 'admin.signingIn' : 'kiosk.unlock') }}</button>
            <button class="secondary" type="button" (click)="cancel()" [disabled]="busy()">{{ i18n.text('kiosk.cancel') }}</button>
          </form>
        }
      } @else {
        <p>{{ i18n.text('kiosk.timeout', { minutes: kiosk.status()!.idle_minutes }) }}</p>
        <p>{{ i18n.text('kiosk.maintenance') }}</p>
        <button class="primary" type="button" (click)="lock()" [disabled]="busy()">{{ i18n.text('kiosk.lock') }}</button>
      }
      @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }
    </section>
  `,
})
export class KioskControls {
  protected readonly kiosk = inject(KioskState);
  protected readonly i18n = inject(I18n);
  readonly unlocked = output<void>();
  readonly authenticating = signal(false);
  readonly busy = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  username = '';
  password = '';

  cancel(): void { this.password = ''; this.authenticating.set(false); this.error.set(null); }

  async unlock(): Promise<void> {
    if (this.busy() || !this.username || !this.password) return;
    this.busy.set(true); this.error.set(null);
    try {
      await this.kiosk.unlock(this.username, this.password);
      this.authenticating.set(false);
      this.unlocked.emit();
    } catch (error) { this.error.set(message(error, 'messages.loginFailed')); }
    finally { this.password = ''; this.busy.set(false); }
  }

  async lock(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(null);
    try { await this.kiosk.lock(); }
    catch (error) { this.error.set(message(error, 'messages.logoutFailed')); }
    finally { this.busy.set(false); }
  }
}
