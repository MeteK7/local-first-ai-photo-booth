import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../shared/api';
import { I18n } from '../shared/i18n';
import { PhoneDownloadAction } from './phone-download';

function setup(provider = 'google-drive', testAllowed = true) {
  const api = {
    phoneSettings: vi.fn().mockResolvedValue({ provider, available: true, test_uploads_allowed: testAllowed }),
    createPhoneLink: vi.fn().mockResolvedValue({ provider, url: 'https://drive.google.com/test',
      qr_image: 'data:image/png;base64,aW1n', expires_at: provider === 'local' ? new Date().toISOString() : null }),
  };
  TestBed.configureTestingModule({ providers: [provideTranslateService(), { provide: Api, useValue: api }] });
  const fixture = TestBed.createComponent(PhoneDownloadAction);
  TestBed.inject(I18n).select('en');
  fixture.componentRef.setInput('assetId', 'selected-result'); fixture.componentRef.setInput('kind', 'creative');
  fixture.detectChanges();
  return { fixture, api, component: fixture.componentInstance };
}

describe('Provider-aware phone download', () => {
  it('shows the cloud notice before uploading and does not imply expiry or a Wi-Fi requirement', async () => {
    const { fixture, api, component } = setup();
    await component.createLink(); fixture.detectChanges();
    expect(api.createPhoneLink).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Anyone with its link');
    expect(fixture.nativeElement.textContent).toContain('no automatic expiry');
    await component.upload(); fixture.detectChanges();
    expect(api.createPhoneLink).toHaveBeenCalledWith('selected-result', 'creative', true);
    expect(fixture.nativeElement.querySelector('.phone-download img')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Connect to the same Wi-Fi');
    expect(fixture.nativeElement.textContent).not.toContain('Expires at');
    fixture.destroy();
  });

  it('retains the existing local flow and expiry', async () => {
    const { fixture, api, component } = setup('local');
    await component.createLink(); fixture.detectChanges();
    expect(api.createPhoneLink).toHaveBeenCalledWith('selected-result', 'creative');
    expect(fixture.nativeElement.textContent).toContain('Connect to the same Wi-Fi');
    expect(fixture.nativeElement.textContent).toContain('Expires at');
    fixture.destroy();
  });

  it('blocks test uploads and never falls back to a local link', async () => {
    const { fixture, api, component } = setup('google-drive', false);
    await component.createLink(); fixture.detectChanges();
    expect(api.createPhoneLink).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('disabled for this test');
    fixture.destroy();
  });

  it('does not show a QR when the upload or sharing fails', async () => {
    const { fixture, api, component } = setup();
    await component.createLink();
    api.createPhoneLink.mockRejectedValue(new Error('offline'));
    await component.upload(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.phone-download img')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role=alert]')).not.toBeNull();
    expect(api.createPhoneLink).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('does not attach an old QR response to a newly selected photo', async () => {
    const { fixture, api, component } = setup();
    await component.createLink();
    let release!: (value: unknown) => void;
    api.createPhoneLink.mockImplementation(() => new Promise(done => { release = done; }));
    const uploading = component.upload();
    fixture.componentRef.setInput('assetId', 'another-result'); fixture.detectChanges();
    release({ provider: 'google-drive', url: 'https://drive.google.com/old-photo', qr_image: 'data:image/png;base64,aW1n', expires_at: null });
    await uploading; fixture.detectChanges();
    expect(component.link()).toBeNull();
    expect(fixture.nativeElement.querySelector('.phone-download img')).toBeNull();
    fixture.destroy();
  });
});
