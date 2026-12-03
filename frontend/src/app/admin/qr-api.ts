import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CloudAction, CloudPhoto, CloudPhotoPage, DriveConnection, QRBatch, QRMode, QRSettings } from '../shared/api';
import { I18n } from '../shared/i18n';

@Injectable({ providedIn: 'root' })
export class QRAdminApi {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(I18n);
  qrSettings() { return firstValueFrom(this.http.get<QRSettings>('/api/admin/qr/settings')); }
  setQRMode(mode: QRMode, allowTestUploads?: boolean) {
    return firstValueFrom(this.http.put<QRSettings>('/api/admin/qr/settings', { mode, allow_test_uploads: allowTestUploads }));
  }
  authorizeDrive() {
    return firstValueFrom(this.http.post<DriveConnection>('/api/admin/qr/authorize', { locale: this.i18n.locale() }));
  }
  checkDrive() { return firstValueFrom(this.http.post<DriveConnection>('/api/admin/qr/connection/check', {})); }
  cloudPhotos(page: number) {
    return firstValueFrom(this.http.get<CloudPhotoPage>('/api/admin/qr/photos', { params: { page } }));
  }
  cloudAction(id: string, action: CloudAction) {
    return firstValueFrom(this.http.post<CloudPhoto>(`/api/admin/qr/photos/${id}/action`, { action }));
  }
  previewCloudBatch(action: CloudAction, olderThanDays: number) {
    return firstValueFrom(this.http.post<QRBatch>('/api/admin/qr/batches/preview', { action, older_than_days: olderThanDays }));
  }
  executeCloudBatch(id: string) {
    return firstValueFrom(this.http.post<QRBatch>(`/api/admin/qr/batches/${id}/execute`, { confirmed: true }));
  }
}
