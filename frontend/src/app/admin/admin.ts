import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { Api, message, Overview } from '../shared/api';
import { I18n, UiMessage } from '../shared/i18n';
import { KioskState } from '../shared/kiosk-state';
import { AdminOverview } from './admin-overview';
import { AdminSection, adminSections } from './admin-sections';
import { CameraSettings } from './camera-settings';
import { DeveloperSettings } from './developer-settings';
import { KioskControls } from './kiosk-controls';
import { PrinterSettings } from './printer-settings';
import { QRDownloads } from './qr-downloads';
import { RecentSessions } from './recent-sessions';
import { ReportIcon } from './report-icon';

@Component({
  selector: 'app-admin',
  imports: [AdminOverview, CameraSettings, DeveloperSettings, KioskControls, PrinterSettings, QRDownloads, RecentSessions, ReportIcon],
  templateUrl: './admin.html',
  styleUrl: './admin.css',
})
export class Admin implements OnInit {
  protected readonly i18n = inject(I18n);
  protected readonly kiosk = inject(KioskState);
  private readonly api = inject(Api);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly navigation = viewChild<ElementRef<HTMLElement>>('navigation');
  readonly overview = signal<Overview | null>(null);
  readonly error = signal<UiMessage[] | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly sections = adminSections;
  readonly activeSection = signal<AdminSection>('overview');
  readonly visited = signal(new Set<AdminSection>(['overview']));
  readonly health = viewChild(AdminOverview);
  readonly authenticated = computed(() => !!this.overview() && this.kiosk.status()?.locked !== true);

  constructor() {
    // Measure the banner, including wrapping and the native Return to Windows action.
    effect(onCleanup => {
      const navigation = this.navigation()?.nativeElement;
      if (!navigation) return;
      const header = this.document.querySelector<HTMLElement>('.site-header');
      const banner = this.document.querySelector<HTMLElement>('.kiosk-maintenance');
      const update = () => {
        const bannerHeight = banner?.getBoundingClientRect().height ?? 0;
        this.document.documentElement.style.setProperty('--admin-banner-height', String(bannerHeight) + 'px');
        this.host.nativeElement.style.setProperty('--admin-header-height', String((header?.getBoundingClientRect().height ?? 0) + bannerHeight) + 'px');
        this.host.nativeElement.style.setProperty('--admin-nav-height', String(navigation.getBoundingClientRect().height) + 'px');
      };
      update();
      let observer: ResizeObserver | undefined;
      onCleanup(() => { observer?.disconnect(); this.document.documentElement.style.removeProperty('--admin-banner-height'); });
      if (typeof ResizeObserver === 'undefined') return;
      observer = new ResizeObserver(update);
      if (header) observer.observe(header);
      if (banner) observer.observe(banner);
      observer.observe(navigation);
    });
  }

  text(key: string): string { return this.i18n.text('admin.layout.' + key); }

  async ngOnInit(): Promise<void> {
    this.loading.set(true); this.error.set(null);
    try { this.overview.set(await this.api.overview()); }
    catch (error) {
      this.overview.set(null);
      if (!(error instanceof HttpErrorResponse && error.status === 401)) {
        this.error.set(message(error, 'messages.adminCheck'));
      }
    } finally { this.loading.set(false); }
  }

  selectSection(section: AdminSection, focusTab = false): void {
    if (this.activeSection() !== section) {
      this.visited.update(current => new Set([...current, section]));
      this.activeSection.set(section);
      if (section === 'overview') void this.health()?.refresh();
    }
    this.document.defaultView?.requestAnimationFrame(() => {
      const button = this.document.getElementById('admin-tab-' + section);
      if (focusTab) button?.focus({ preventScroll: true });
      // Reveal a clipped tab horizontally without scrolling the document to it.
      const tabs = button?.parentElement;
      if (button && tabs) {
        const tab = button.getBoundingClientRect(), viewport = tabs.getBoundingClientRect();
        const delta = tab.left < viewport.left ? tab.left - viewport.left : tab.right > viewport.right ? tab.right - viewport.right : 0;
        if (delta) tabs.scrollBy?.({ left: delta, behavior: 'instant' });
      }
      this.document.defaultView?.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
  }

  tabKey(event: KeyboardEvent): void {
    const index = this.sections.findIndex(section => section.id === this.activeSection());
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % this.sections.length;
    else if (event.key === 'ArrowLeft') next = (index + this.sections.length - 1) % this.sections.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = this.sections.length - 1;
    else return;
    event.preventDefault();
    this.selectSection(this.sections[next].id, true);
  }

  async logout(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(null);
    try {
      await this.kiosk.lock();
      this.overview.set(null);
      this.activeSection.set('overview'); this.visited.set(new Set(['overview']));
    } catch (error) { this.error.set(message(error, 'messages.logoutFailed')); }
    finally { this.busy.set(false); }
  }
}
