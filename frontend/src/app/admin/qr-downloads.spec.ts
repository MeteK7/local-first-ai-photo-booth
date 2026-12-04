import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { CloudPhoto, QRSettings } from '../shared/api';
import { I18n } from '../shared/i18n';
import { QRAdminApi } from './qr-api';
import { QRDownloads } from './qr-downloads';

const state: QRSettings = { mode: 'google-drive', changed_at: null, active_session: false, allow_test_uploads: false,
  developer_enabled: false, pending_cancellations: 0, connection: { state: 'authorized', account: 'booth@example.invalid',
    error: null, checked_at: null, authorization_url: null } };
const photo: CloudPhoto = { id: 'cloud-photo', session_id: 'session-reference', kind: 'creative', uploaded_at: '2026-12-01T12:00:00Z',
  created_at: '2026-12-01T12:00:00Z', age_days: 2, byte_size: 1000, upload_status: 'ready', cloud_state: 'in-trash',
  sharing_status: 'shared', desired_access: 'shared', last_sync_at: null, restricted_at: null, deleted_at: null,
  outside_folder: true, is_test: true, local_exists: false, last_error: null };

async function setup(active = false) {
  const api = { qrSettings: vi.fn().mockResolvedValue({ ...state, active_session: active }),
    cloudPhotos: vi.fn().mockResolvedValue({ items: [photo], page: 1, page_size: 20, total: 1 }),
    setQRMode: vi.fn().mockResolvedValue(state), cloudAction: vi.fn().mockResolvedValue(photo),
    previewCloudBatch: vi.fn().mockResolvedValue({ id: 'selection', action: 'delete', count: 2, processed: 0, failed: 0, done: false }),
    executeCloudBatch: vi.fn().mockResolvedValue({ id: 'selection', action: 'delete', count: 2, processed: 2, failed: 1, done: true }),
  };
  TestBed.configureTestingModule({ providers: [provideTranslateService(), { provide: QRAdminApi, useValue: api }] });
  const fixture = TestBed.createComponent(QRDownloads);
  TestBed.inject(I18n).select('en'); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
  const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
  dialog.showModal = vi.fn(); dialog.close = vi.fn();
  return { fixture, api, component: fixture.componentInstance, dialog };
}

describe('QR download administration', () => {
  it('shows trash as possibly reachable and tracks local existence separately', async () => {
    const { fixture } = await setup();
    expect(fixture.nativeElement.textContent).toContain('In trash (link may still work)');
    expect(fixture.nativeElement.textContent).toContain('Local photo unavailable');
    expect(fixture.nativeElement.textContent).toContain('Moved outside');
    expect(fixture.nativeElement.textContent).toContain('TEST MODE');
    fixture.destroy();
  });

  it('requires confirmation before permanently deleting a photo', async () => {
    const { fixture, api, component, dialog } = await setup();
    component.ask(photo, 'delete'); fixture.detectChanges();
    expect(dialog.showModal).toHaveBeenCalled();
    expect(dialog.textContent).toContain('without moving them to trash');
    expect(api.cloudAction).not.toHaveBeenCalled();
    component.cancelConfirmation(); expect(api.cloudAction).not.toHaveBeenCalled();
    component.ask(photo, 'delete'); component.confirm();
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    expect(api.cloudAction).toHaveBeenCalledExactlyOnceWith('cloud-photo', 'delete');
    fixture.destroy();
  });

  it('confirms the snapshot count and reports partial bulk failures', async () => {
    const { fixture, api, component, dialog } = await setup();
    component.days = 7; component.preview('delete');
    await vi.waitFor(() => expect(component.busy()).toBe(false)); fixture.detectChanges();
    expect(api.previewCloudBatch).toHaveBeenCalledWith('delete', 7);
    expect(dialog.textContent).toContain('2 selected Drive photos');
    expect(api.executeCloudBatch).not.toHaveBeenCalled();
    component.confirm(); await vi.waitFor(() => expect(component.busy()).toBe(false)); fixture.detectChanges();
    expect(component.progress()?.failed).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('1 failed');
    fixture.destroy();
  });

  it('does not report a failed deletion as successful', async () => {
    const { fixture, api, component } = await setup();
    api.cloudAction.mockRejectedValue(new Error('offline'));
    component.ask(photo, 'delete'); component.confirm();
    await vi.waitFor(() => expect(component.busy()).toBe(false)); fixture.detectChanges();
    expect(component.notice()).toBe('');
    expect(component.photos()?.items[0].deleted_at).toBeNull();
    expect(fixture.nativeElement.querySelector('[role=alert]')).not.toBeNull();
    fixture.destroy();
  });

  it('disables mode changes while a customer session is active', async () => {
    const { fixture, api } = await setup(true);
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBe(true);
    expect(api.setQRMode).not.toHaveBeenCalled();
    fixture.destroy();
  });
});
