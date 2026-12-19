import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';
import { PhotoPrintAction } from './photo-print';

describe('Photo print', () => {
  it('confirms a repeat order and sends the selected number of copies once', async () => {
    TestBed.configureTestingModule({
      providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(PhotoPrintAction);
    fixture.componentRef.setInput('assetId', 'photo');
    fixture.componentRef.setInput('kind', 'original');
    const http = TestBed.inject(HttpTestingController);
    const endpoint = '/api/sessions/current/photos/print-jobs';
    const button = (label: string) =>
      Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
        .find(control => control.textContent?.trim() === label)!;
    fixture.detectChanges();
    http.expectOne(request => request.url === endpoint && request.method === 'GET')
      .flush({ id: 'first', state: 'sent', detail: 'Sent', copies: 1 });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(button('Print Again')?.disabled).toBe(false);
    });

    const quantity = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    quantity.value = '4';
    quantity.dispatchEvent(new Event('change'));
    button('Print Again').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Copies: 4');
    http.expectNone(endpoint);
    button('Cancel').click();
    fixture.detectChanges();
    http.expectNone(endpoint);

    button('Print Again').click();
    fixture.detectChanges();
    const confirm = button('Yes, print again');
    confirm.click();
    confirm.click();
    const order = http.expectOne(endpoint);
    expect(order.request.method).toBe('POST');
    expect(order.request.body).toEqual({
      asset_id: 'photo', kind: 'original', copies: 4, after_job_id: 'first', confirmed_uncertain: false,
    });
    order.flush({ id: 'second', state: 'sent', detail: 'Sent', copies: 4 });
    await fixture.whenStable();
    http.verify();
    fixture.destroy();
  });
});
