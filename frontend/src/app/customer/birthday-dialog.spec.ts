import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { describe, it, expect, vi } from 'vitest';
import { BirthdayDialog } from './birthday-dialog';
import { I18n } from '../shared/i18n';
import { mockModalDialogs } from '../../testing/modal-dialog';
mockModalDialogs();
describe('Birthday personalization', () => {
 it('supports Turkish touch entry, the length limit, editing and skipping', () => {
  TestBed.configureTestingModule({providers:[provideTranslateService()]});
  const fixture=TestBed.createComponent(BirthdayDialog); fixture.detectChanges();
  const dialog=fixture.componentInstance;
  TestBed.inject(I18n).select('tr');
  const saved=vi.fn(); dialog.saved.subscribe(saved);
  dialog.open(''); dialog.type('i'); expect(dialog.name()).toBe('İ');
  dialog.type('ş'); expect(dialog.name()).toBe('İş');
  dialog.apply(); expect(saved).toHaveBeenCalledWith('İş');
  dialog.open('old name'); dialog.setName('x'.repeat(40)); expect(dialog.name().length).toBe(32);
  dialog.done(''); expect(saved).toHaveBeenLastCalledWith('');
 });
});
