import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18n } from '../shared/i18n';
import { CameraSettings } from './camera-settings';

const url = '/api/admin/camera/settings';
const backup = { mode: 'auto', state: 'ready', active_camera: 'logitech', model: 'Logitech HD Webcam C270', messages: [] };

function setup() {
  TestBed.configureTestingModule({ providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(CameraSettings);
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(I18n).select('en');
  fixture.detectChanges();
  return { fixture, http };
}

describe('Camera settings', () => {
  afterEach(() => vi.useRealTimers());

  it('shows all three choices, the active camera and automatic fallback feedback', async () => {
    const { fixture, http } = setup();
    http.expectOne(url).flush(backup);
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('input[type=radio]').length).toBe(3);
    expect(fixture.nativeElement.querySelector('input[value=auto]').checked).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Logitech HD Webcam C270');
    expect(fixture.nativeElement.textContent).toContain('automatically return to Nikon');
    http.verify(); fixture.destroy();
  });

  it('persists a forced unavailable selection and displays connection feedback', async () => {
    const { fixture, http } = setup();
    http.expectOne(url).flush(backup);
    await fixture.whenStable(); fixture.detectChanges();
    const radio = fixture.nativeElement.querySelector('input[value=nikon]') as HTMLInputElement;
    radio.click(); fixture.detectChanges();
    const request = http.expectOne(url);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ mode: 'nikon' });
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBe(true);
    request.flush({ mode: 'nikon', state: 'unavailable', active_camera: null, messages: [{ key: 'messages.cameraUnavailable' }] });
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[value=nikon]').checked).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Camera selection saved');
    expect(fixture.nativeElement.textContent).toContain('Check its connection');
    http.verify(); fixture.destroy();
  });

  it('refreshes the active camera on reconnection and stops polling on destruction', async () => {
    vi.useFakeTimers();
    const { fixture, http } = setup();
    http.expectOne(url).flush(backup);
    await Promise.resolve(); fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(3000);
    http.expectOne(url).flush({ ...backup, active_camera: 'nikon', model: 'Nikon D5600' });
    await Promise.resolve(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nikon D5600');
    expect(fixture.nativeElement.textContent).not.toContain('Using the Logitech backup');
    fixture.destroy(); await vi.advanceTimersByTimeAsync(6000);
    http.expectNone(url); http.verify();
  });

  it('retains the previous selection and reports a failed save', async () => {
    const { fixture, http } = setup();
    http.expectOne(url).flush(backup); await fixture.whenStable();
    const saving = fixture.componentInstance.select('nikon');
    http.expectOne(url).flush({}, { status: 503, statusText: 'Unavailable' });
    await saving; fixture.detectChanges();
    expect(fixture.componentInstance.state()?.mode).toBe('auto');
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('could not be saved');
    http.verify(); fixture.destroy();
  });
});
