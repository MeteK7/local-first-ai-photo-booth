import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Api, message, PhoneLink, PhotoResultKind } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';

@Component({
  selector: 'app-phone-download',
  styles: [`
    :host { display: contents; }
    .phone-download-notice { flex: 0 0 100%; order: 1; min-inline-size: 0; }
    .phone-download-actions { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 12px; }
    .phone-download-actions > button { min-inline-size: 0; }
    .phone-download-actions .phone-not-now { background: #4b2934; border-color: #ad6476; color: var(--danger); }
    .phone-download-actions .phone-not-now:hover:enabled { background: #603242; }
  `],
  template: `
    <button type="button" class="secondary icon-action" [disabled]="disabled() || pending()" (click)="createLink()">
      <span class="action-icon qr-icon" aria-hidden="true"></span>
      <span>
        @if (pending()) { {{ i18n.text('phone.creating') }} }
        @else { {{ i18n.text(link() ? 'phone.newCode' : 'phone.action') }} }
      </span>
    </button>
    @if (driveNotice()) {
      <section class="phone-download-notice" [attr.aria-label]="i18n.text('qr.noticeTitle')">
        <p>{{ i18n.text('qr.customerNotice') }}</p>
        <div class="phone-download-actions">
          <button type="button" class="primary" [disabled]="pending() || disabled()" (click)="upload()">{{ i18n.text('qr.upload') }}</button>
          <button type="button" class="secondary phone-not-now" [disabled]="pending()" (click)="driveNotice.set(false)">{{ i18n.text('qr.notNow') }}</button>
        </div>
      </section>
    }
    @if (link(); as phone) {
      <section class="phone-download" [attr.aria-label]="i18n.text('phone.section', { name: resultName() })">
        <img [src]="phone.qr_image" [alt]="i18n.text('phone.qrAlt', { name: resultName() })">
        <div>
          <strong>{{ resultName() }}</strong>
          @if (phone.provider === 'google-drive') {
            <p>{{ i18n.text('qr.phoneInstructions') }}</p>
            <p>{{ i18n.text('qr.customerNotice') }}</p>
          } @else {
            <p>{{ i18n.text('phone.instructions') }}</p>
            @if (phone.expires_at) { <p>{{ i18n.text('phone.expiry', { time: i18n.date(phone.expires_at, 'short') }) }}</p> }
          }
        </div>
      </section>
    }
    @if (error(); as errors) { <p class="phone-download-error error" role="alert">{{ i18n.notices(errors) }}</p> }
  `,
})
export class PhoneDownloadAction {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  readonly assetId = input.required<string>();
  readonly kind = input.required<PhotoResultKind>();
  readonly label = input('');
  readonly disabled = input(false);
  readonly link = signal<PhoneLink | null>(null);
  readonly pending = signal(false);
  readonly driveNotice = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly resultName = computed(() => this.label() || this.i18n.text({
    original: 'common.original', filmstrip: 'studio.experience.signature-strip.name',
    effect: 'studio.processed', creative: 'studio.creativePhoto',
  }[this.kind()]));

  constructor() {
    effect(() => { this.assetId(); this.kind(); this.link.set(null); this.driveNotice.set(false); this.error.set(null); });
  }

  async createLink(): Promise<void> {
    if (this.pending() || this.disabled()) return;
    const assetId = this.assetId(), kind = this.kind();
    this.pending.set(true);
    this.error.set(null);
    try {
      const settings = await this.api.phoneSettings();
      if (this.assetId() !== assetId || this.kind() !== kind) return;
      if (settings.provider === 'google-drive') {
        if (!settings.test_uploads_allowed) { this.error.set([{ key: 'qr.testDisabled' }]); return; }
        this.driveNotice.set(true);
      } else {
        const link = await this.api.createPhoneLink(assetId, kind);
        if (this.assetId() === assetId && this.kind() === kind) this.link.set(link);
      }
    } catch (error) {
      this.error.set(message(error, 'messages.phoneRequest'));
    } finally {
      this.pending.set(false);
    }
  }

  async upload(): Promise<void> {
    if (this.pending() || this.disabled() || !this.driveNotice()) return;
    this.pending.set(true); this.error.set(null);
    const assetId = this.assetId(), kind = this.kind();
    try {
      const link = await this.api.createPhoneLink(assetId, kind, true);
      if (this.assetId() === assetId && this.kind() === kind) { this.link.set(link); this.driveNotice.set(false); }
    } catch (error) { this.error.set(message(error, 'messages.phoneRequest')); }
    finally { this.pending.set(false); }
  }
}
