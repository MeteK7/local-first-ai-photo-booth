import { Component, ElementRef, inject, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CloudPhoto, CloudPhotoPage, message, QRBatch, QRMode, QRSettings } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { QRAdminApi } from './qr-api';

@Component({
  selector: 'app-qr-downloads', imports: [FormsModule],
  styles: [`
    :host { display: grid; gap: 16px; border-block: 1px solid #74818b; margin-block: 24px; padding-block: 24px; min-width: 0; }
    h2, h3, p { margin: 0; } fieldset { display: flex; gap: 24px; flex-wrap: wrap; padding: 16px; }
    label { display: flex; align-items: center; gap: 12px; min-height: 48px; }
    input[type=checkbox], input[type=radio] { width: 24px; height: 24px; }
    input[type=number] { font: inherit; width: 100px; padding: 8px; }
    .qr-thumb { width: 76px; height: 76px; object-fit: contain; background: #f3eee6; }
    td { vertical-align: top; } td small { display: block; margin-top: 6px; } code { overflow-wrap: anywhere; }
    .qr-table { overflow-x: auto; } .qr-table table { min-width: 850px; }
    .qr-row-actions { display: flex; flex-direction: column; gap: 8px; }
    .qr-pagination { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    dialog { max-width: min(560px, calc(100vw - 40px)); border: 1px solid #74818b; padding: 24px; border-radius: 12px; color: inherit; }
    dialog::backdrop { background: #12202c99; } dialog p { margin: 16px 0; } .qr-error { color: #962a2a; }
  `],
  template: `
    <h2>{{ i18n.text('qr.title') }}</h2>
    @if (state(); as data) {
      <fieldset [disabled]="busy() || data.active_session">
        <legend>{{ i18n.text('qr.modeTitle') }}</legend>
        @for (mode of modes; track mode) {
          <label><input type="radio" name="qr-mode" [value]="mode" [checked]="data.mode === mode" (change)="select(mode)">
            {{ i18n.text('qr.mode.' + mode) }}</label>
        }
      </fieldset>
      @if (data.active_session) { <p>{{ i18n.text('qr.activeSession') }}</p> }
      @if (data.changed_at) { <p>{{ i18n.text('qr.changed', { time: i18n.date(data.changed_at, 'medium') }) }}</p> }
      <div role="status">
        <p>{{ i18n.text('qr.connectionTitle') }}: <strong>{{ i18n.text('qr.connection.' + data.connection.state) }}</strong></p>
        @if (data.connection.account) { <p>{{ data.connection.account }}</p> }
        @if (data.connection.checked_at) { <p>{{ i18n.text('qr.checked', { time: i18n.date(data.connection.checked_at, 'medium') }) }}</p> }
        @if (data.connection.error) { <p class="qr-error">{{ i18n.text(data.connection.error) }}</p> }
      </div>
      @if (data.connection.state === 'not-configured') { <p>{{ i18n.text('qr.setupHint') }}</p> }
      <div class="actions">
        <button type="button" class="secondary" [disabled]="busy() || data.active_session || data.connection.state === 'authorizing'" (click)="authorize()">{{ i18n.text('qr.authorize') }}</button>
        <button type="button" class="secondary" [disabled]="busy()" (click)="checkConnection()">{{ i18n.text('qr.checkConnection') }}</button>
        <button type="button" class="secondary" [disabled]="busy()" (click)="refreshSettings()">{{ i18n.text('qr.refreshSettings') }}</button>
      </div>
      @if (data.connection.authorization_url; as url) {
        <p>{{ i18n.text('qr.authHint') }}</p>
        <a class="primary" [href]="url" target="_blank" rel="noopener noreferrer">{{ i18n.text('qr.openGoogle') }}</a>
      }
      <label><input type="checkbox" [checked]="data.allow_test_uploads"
        [disabled]="busy() || data.active_session || !data.developer_enabled" (change)="testUploads($event)">{{ i18n.text('qr.allowTestUploads') }}</label>
      <p>{{ i18n.text('qr.testUploadsHint') }}</p>
      @if (data.pending_cancellations) { <p role="status">{{ i18n.text('qr.pendingCount', { count: data.pending_cancellations }) }}</p> }
    } @else { <p role="status">{{ i18n.text('qr.loading') }}</p> }

    <h3>{{ i18n.text('qr.photosTitle') }}</h3>
    <p>{{ i18n.text('qr.manualRetention') }}</p>
    <div class="actions">
      <button type="button" class="secondary" [disabled]="busy()" (click)="refreshAll()">{{ i18n.text('qr.refreshAll') }}</button>
      <label>{{ i18n.text('qr.olderThan') }} <input type="number" min="0" max="36500" step="1" [(ngModel)]="days" [disabled]="busy()"> {{ i18n.text('qr.days') }}</label>
      <button type="button" class="secondary" [disabled]="busy() || !validDays()" (click)="preview('restrict')">{{ i18n.text('qr.bulkRestrict') }}</button>
      <button type="button" class="secondary" [disabled]="busy() || !validDays()" (click)="preview('delete')">{{ i18n.text('qr.bulkDelete') }}</button>
    </div>
    @if (photos(); as page) {
      <div class="qr-table"><table>
        <thead><tr>
          <th scope="col">{{ i18n.text('qr.photo') }}</th><th scope="col">{{ i18n.text('qr.uploaded') }}</th>
          <th scope="col">{{ i18n.text('qr.session') }}</th><th scope="col">{{ i18n.text('qr.status') }}</th>
          <th scope="col">{{ i18n.text('qr.lastSync') }}</th><th scope="col">{{ i18n.text('qr.actions') }}</th>
        </tr></thead>
        <tbody>@for (photo of page.items; track photo.id) {
          <tr>
            <td>@if (photo.local_exists) {
              <img class="qr-thumb" [src]="'/api/admin/qr/photos/' + photo.id + '/thumbnail'" [alt]="i18n.text('qr.thumbnail')" loading="lazy">
            } @else { <small>{{ i18n.text('qr.localMissing') }}</small> }
            @if (photo.is_test) { <small>{{ i18n.text('developer.badge') }}</small> }</td>
            <td>{{ i18n.date(photo.uploaded_at || photo.created_at, 'medium') }}
              <small>{{ i18n.text('qr.age', { count: photo.age_days }) }}</small><small>{{ i18n.text('qr.size', { count: photo.byte_size }) }}</small>
              @if (!photo.uploaded_at) { <small>{{ i18n.text('qr.notUploaded') }}</small> }</td>
            <td><code>{{ photo.session_id }}</code><small>{{ i18n.text('qr.kind.' + photo.kind) }}</small></td>
            <td>{{ i18n.text('qr.cloud.' + photo.cloud_state) }}<small>{{ i18n.text('qr.sharing.' + photo.sharing_status) }}</small>
              @if (photo.outside_folder) { <small>{{ i18n.text('qr.outsideFolder') }}</small> }
              @if (photo.desired_access === 'deleted' && !photo.deleted_at) { <small>{{ i18n.text('qr.deletionPending') }}</small> }
              @if (photo.last_error) { <small class="qr-error">{{ i18n.text(photo.last_error) }}</small> }</td>
            <td>{{ photo.last_sync_at ? i18n.date(photo.last_sync_at, 'medium') : i18n.text('qr.neverSynced') }}</td>
            <td><div class="qr-row-actions">
              <button type="button" class="secondary" [disabled]="busy() || !!photo.deleted_at" (click)="ask(photo, 'restrict')">{{ i18n.text('qr.restrict') }}</button>
              <button type="button" class="secondary" [disabled]="busy() || !!photo.deleted_at" (click)="ask(photo, 'delete')">{{ i18n.text('qr.delete') }}</button>
            </div></td>
          </tr>
        } @empty { <tr><td colspan="6">{{ i18n.text('qr.empty') }}</td></tr> }</tbody>
      </table></div>
      <div class="qr-pagination">
        <button type="button" class="secondary" [disabled]="busy() || page.page <= 1" (click)="loadPage(page.page - 1)">{{ i18n.text('qr.previous') }}</button>
        <span>{{ i18n.text('qr.page', { page: page.page, count: page.total }) }}</span>
        <button type="button" class="secondary" [disabled]="busy() || page.page * page.page_size >= page.total" (click)="loadPage(page.page + 1)">{{ i18n.text('qr.next') }}</button>
      </div>
    }
    @if (progress(); as batch) { <p role="status">{{ i18n.text('qr.progress', { count: batch.count, processed: batch.processed, failed: batch.failed }) }}</p> }
    @if (notice()) { <p role="status">{{ notice() }}</p> }
    @if (error(); as errors) { <p class="error" role="alert">{{ i18n.notices(errors) }}</p> }

    <dialog #confirmation (cancel)="cancelConfirmation()" (close)="plan.set(null)" aria-labelledby="qr-confirm-title">
      @if (plan(); as item) {
        <h3 id="qr-confirm-title">{{ i18n.text(item.action === 'delete' ? 'qr.deleteTitle' : 'qr.restrictTitle') }}</h3>
        <p>{{ i18n.text(item.action === 'delete' ? 'qr.deleteConfirm' : 'qr.restrictConfirm', { count: item.count }) }}</p>
        <div class="actions">
          <button type="button" class="secondary" (click)="cancelConfirmation()">{{ i18n.text('qr.dismiss') }}</button>
          <button type="button" class="primary" (click)="confirm()">{{ i18n.text('qr.confirm') }}</button>
        </div>
      }
    </dialog>
  `,
})
export class QRDownloads implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(QRAdminApi);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('confirmation');
  readonly modes: QRMode[] = ['local', 'google-drive'];
  readonly state = signal<QRSettings | null>(null);
  readonly photos = signal<CloudPhotoPage | null>(null);
  readonly busy = signal(false);
  readonly error = signal<UiMessage[] | null>(null);
  readonly notice = signal('');
  readonly progress = signal<QRBatch | null>(null);
  readonly plan = signal<{ action: 'restrict' | 'delete'; count: number; photo?: CloudPhoto; batch?: QRBatch } | null>(null);
  days = 1;
  private timer?: ReturnType<typeof setInterval>;
  private stopped = false;

  ngOnInit(): void {
    void this.refreshSettings(); void this.loadPage(1);
    this.timer = setInterval(() => {
      if (!this.busy() && this.state()?.connection.state === 'authorizing') void this.refreshSettings();
    }, 1500);
  }
  ngOnDestroy(): void { this.stopped = true; clearInterval(this.timer); }
  validDays(): boolean { return Number.isInteger(this.days) && this.days >= 0 && this.days <= 36500; }
  async refreshSettings(): Promise<void> {
    try { const data = await this.api.qrSettings(); if (!this.stopped) this.state.set(data); }
    catch (error) { if (!this.stopped) this.error.set(message(error, 'qr.unavailable')); }
  }
  async loadPage(page: number): Promise<void> {
    try { const data = await this.api.cloudPhotos(page); if (!this.stopped) this.photos.set(data); }
    catch (error) { if (!this.stopped) this.error.set(message(error, 'qr.unavailable')); }
  }
  select(mode: QRMode): void { void this.run(async () => { this.state.set(await this.api.setQRMode(mode)); }); }
  testUploads(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    void this.run(async () => { this.state.set(await this.api.setQRMode(this.state()!.mode, checked)); });
  }
  authorize(): void { void this.run(async () => {
    const connection = await this.api.authorizeDrive(); this.state.update(data => data && ({ ...data, connection }));
  }); }
  checkConnection(): void { void this.run(async () => {
    const connection = await this.api.checkDrive(); this.state.update(data => data && ({ ...data, connection }));
  }); }
  ask(photo: CloudPhoto, action: 'restrict' | 'delete'): void {
    if (this.busy()) return;
    this.plan.set({ action, count: 1, photo }); this.dialog()?.nativeElement.showModal();
  }
  preview(action: 'restrict' | 'delete'): void {
    if (!this.validDays()) return;
    void this.run(async () => {
      const batch = await this.api.previewCloudBatch(action, this.days);
      this.plan.set({ action, count: batch.count, batch }); this.dialog()?.nativeElement.showModal();
    });
  }
  cancelConfirmation(): void { this.dialog()?.nativeElement.close(); this.plan.set(null); }
  confirm(): void {
    const plan = this.plan(); if (!plan || this.busy()) return;
    this.cancelConfirmation();
    void this.run(async () => {
      if (plan.photo) await this.api.cloudAction(plan.photo.id, plan.action);
      else if (plan.batch) await this.processBatch(plan.batch);
      await this.loadPage(this.photos()?.page ?? 1); await this.refreshSettings();
      this.notice.set(this.i18n.text('qr.operationFinished'));
    });
  }
  refreshAll(): void { void this.run(async () => {
    await this.processBatch(await this.api.previewCloudBatch('refresh', 0));
    await this.loadPage(this.photos()?.page ?? 1); await this.refreshSettings();
  }); }
  private async processBatch(batch: QRBatch): Promise<void> {
    this.progress.set(batch);
    while (!batch.done && !this.stopped) { batch = await this.api.executeCloudBatch(batch.id); this.progress.set(batch); }
  }
  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy() || this.stopped) return;
    this.busy.set(true); this.error.set(null); this.notice.set('');
    try { await action(); }
    catch (error) { this.error.set(message(error, 'qr.unavailable')); await this.loadPage(this.photos()?.page ?? 1); await this.refreshSettings(); }
    finally { this.busy.set(false); }
  }
}
