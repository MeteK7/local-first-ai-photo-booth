import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { I18n } from '../shared/i18n';
import { KioskState, KioskStatus } from '../shared/kiosk-state';
import { KioskControls } from './kiosk-controls';

function setup() {
  const status = signal<KioskStatus>({ enabled: true, locked: true, idle_minutes: 10, expires_at: null, os_enforcement: 'deployment_required' });
  const kiosk = { status, unavailable: signal(false), unlock: vi.fn(), lock: vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({ providers: [provideTranslateService(), { provide: KioskState, useValue: kiosk }] });
  const fixture = TestBed.createComponent(KioskControls);
  TestBed.inject(I18n).select('en');
  fixture.detectChanges();
  return { fixture, kiosk };
}

describe('Kiosk controls', () => {
  it('shows locked status and requests credentials only after Unlock Kiosk', () => {
    const { fixture } = setup();
    expect(fixture.nativeElement.textContent).toContain('Locked · Customer mode');
    expect(fixture.nativeElement.querySelector('input[type=password]')).toBeNull();
    fixture.nativeElement.querySelector('button').click(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type=password]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Windows Assigned Access');
  });

  it('clears rejected passwords and leaves the kiosk locked', async () => {
    const { fixture, kiosk } = setup();
    kiosk.unlock.mockRejectedValue(new HttpErrorResponse({ status: 401, error: { detail: 'The username or password is incorrect.' } }));
    const control = fixture.componentInstance;
    control.authenticating.set(true); control.username = 'operator'; control.password = 'incorrect';
    await control.unlock(); fixture.detectChanges();
    expect(control.password).toBe('');
    expect(kiosk.status().locked).toBe(true);
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('incorrect');
    expect(fixture.nativeElement.textContent).not.toContain('Unlocked · Administrator mode');
  });

  it('shows administrator status after authorization and exposes a working return control', async () => {
    const { fixture, kiosk } = setup();
    kiosk.unlock.mockImplementation(async () => { kiosk.status.update(value => ({ ...value, locked: false })); });
    const control = fixture.componentInstance;
    const authorized = vi.fn(); control.unlocked.subscribe(authorized);
    control.username = 'operator'; control.password = 'test-password';
    await control.unlock(); fixture.detectChanges();
    expect(control.password).toBe('');
    expect(authorized).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent).toContain('Unlocked · Administrator mode');
    expect(fixture.nativeElement.textContent).toContain('10 minutes');
    await control.lock();
    expect(kiosk.lock).toHaveBeenCalledOnce();
  });
});
