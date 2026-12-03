import { HttpClient } from '@angular/common/http';
import { DOCUMENT, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

export interface KioskStatus {
  enabled: boolean;
  locked: boolean;
  idle_minutes: number;
  expires_at: string | null;
  os_enforcement: 'deployment_required';
}

@Injectable({ providedIn: 'root' })
export class KioskState {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  readonly status = signal<KioskStatus | null>(null);
  readonly unavailable = signal(false);
  private lastActivity = 0;
  private started = false;
  private revision = 0;
  private deadlineTimer?: ReturnType<typeof setTimeout>;

  async refresh(): Promise<void> {
    const revision = ++this.revision;
    try {
      const previous = this.status();
      const status = await firstValueFrom(this.http.get<KioskStatus>('/api/admin/kiosk/status'));
      if (revision !== this.revision) return;
      this.status.set(status);
      this.unavailable.set(false);
      clearTimeout(this.deadlineTimer);
      if (!status.locked && status.expires_at) {
        this.deadlineTimer = setTimeout(() => void this.expire(), Math.max(0, Date.parse(status.expires_at) - Date.now()));
      }
      if (status.locked && previous && !previous.locked) await this.router.navigateByUrl('/session', { replaceUrl: true });
    } catch {
      if (revision !== this.revision) return;
      this.unavailable.set(true);
      // Hide maintenance UI on connection loss; server authorization remains authoritative.
      if (this.status() && !this.status()!.locked) {
        this.status.update(value => value && { ...value, locked: true, expires_at: null });
        await this.router.navigateByUrl('/session', { replaceUrl: true });
      }
    }
  }

  async unlock(username: string, password: string): Promise<void> {
    await firstValueFrom(this.http.post('/api/admin/kiosk/unlock', { username, password }));
    await this.refresh();
    if (this.status()?.locked !== false || this.unavailable()) throw new Error('Maintenance unavailable');
  }

  async lock(): Promise<void> {
    // Presentation only. Assigned Access/Edge kiosk mode supplies actual fullscreen enforcement.
    if (this.status()?.enabled && !this.document.fullscreenElement) {
      void this.document.documentElement.requestFullscreen?.().catch(() => {});
    }
    try { await firstValueFrom(this.http.post('/api/admin/kiosk/lock', {})); }
    finally { await this.refresh(); }
    await this.router.navigateByUrl('/session', { replaceUrl: true });
  }

  private async expire(): Promise<void> {
    await this.refresh();
  }

  private async activity(event: Event): Promise<void> {
    if (!event.isTrusted || this.status()?.locked !== false || Date.now() - this.lastActivity < 15000) return;
    this.lastActivity = Date.now();
    try {
      await firstValueFrom(this.http.post('/api/admin/kiosk/activity', {}));
      await this.refresh();
    } catch { await this.refresh(); }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    void this.refresh();
    const timer = setInterval(() => void this.refresh(), 5000);
    const activity = (event: Event) => void this.activity(event);
    const customer = () => this.status()?.enabled !== false && this.status()?.locked !== false;
    const context = (event: Event) => { if (customer()) event.preventDefault(); };
    const keys = (event: KeyboardEvent) => {
      if (!customer()) return;
      const editing = event.target instanceof Element && !!event.target.closest('input, textarea, [contenteditable=true]');
      const editShortcut = editing && !event.altKey && !event.metaKey && !event.shiftKey && ['a', 'c', 'v', 'x'].includes(event.key.toLowerCase());
      if (/^F\d{1,2}$/.test(event.key) || event.metaKey || event.altKey || ((event.ctrlKey || event.metaKey) && !editShortcut)) {
        event.preventDefault();
      }
    };
    for (const name of ['pointerdown', 'keydown', 'input', 'wheel']) this.document.addEventListener(name, activity, { passive: true });
    this.document.addEventListener('contextmenu', context);
    this.document.addEventListener('keydown', keys);
    this.destroy.onDestroy(() => {
      clearInterval(timer); clearTimeout(this.deadlineTimer);
      for (const name of ['pointerdown', 'keydown', 'input', 'wheel']) this.document.removeEventListener(name, activity);
      this.document.removeEventListener('contextmenu', context);
      this.document.removeEventListener('keydown', keys);
    });
  }
}
