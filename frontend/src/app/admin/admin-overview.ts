import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnDestroy, OnInit, output, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { Api, CameraStatus, PrinterSettingsView, QRSettings } from '../shared/api';
import { DeveloperState } from '../shared/developer-state';
import { I18n } from '../shared/i18n';
import { KioskState } from '../shared/kiosk-state';
import { AdminSection } from './admin-sections';
import { QRAdminApi } from './qr-api';
import { ReportIcon } from './report-icon';

type Check = 'database' | 'camera' | 'printer' | 'delivery';
interface Health { database: 'ready' | 'unavailable'; storage: 'ready' | 'unavailable'; }

@Component({
  selector: 'app-admin-overview',
  imports: [ReportIcon],
  templateUrl: './admin-overview.html',
  styleUrl: './admin-overview.css',
})
export class AdminOverview implements OnInit, OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly qr = inject(QRAdminApi);
  private readonly http = inject(HttpClient);
  private readonly kiosk = inject(KioskState);
  private readonly developer = inject(DeveloperState);
  readonly navigate = output<AdminSection>();
  readonly health = signal<Health | null>(null);
  readonly camera = signal<CameraStatus | null>(null);
  readonly printer = signal<PrinterSettingsView | null>(null);
  readonly delivery = signal<QRSettings | null>(null);
  readonly pending = signal(new Set<Check>());
  readonly failed = signal(new Set<Check>());
  readonly updatedAt = signal<string | null>(null);
  readonly busy = computed(() => this.pending().size > 0);
  private stopped = false;
  readonly checks: { id: Check; icon: string; target: AdminSection }[] = [
    { id: 'database', icon: 'database', target: 'maintenance' },
    { id: 'camera', icon: 'photography', target: 'devices' },
    { id: 'printer', icon: 'printing', target: 'devices' },
    { id: 'delivery', icon: 'qr', target: 'delivery' },
  ];
  readonly warnings = computed(() => {
    const items: { key: string; section: AdminSection }[] = [];
    for (const check of this.checks) {
      if (this.state(check.id) === 'unknown') items.push({ key: check.id + 'Unknown', section: check.target });
      else if (this.state(check.id) === 'warning') items.push({ key: check.id + 'Warning', section: check.target });
    }
    if (this.health()?.storage === 'unavailable') items.push({ key: 'storageWarning', section: 'maintenance' });
    if (this.camera()?.mode === 'auto' && this.camera()?.active_camera === 'logitech') items.push({ key: 'backupWarning', section: 'devices' });
    if (this.kiosk.status()?.enabled === false) items.push({ key: 'kioskWarning', section: 'maintenance' });
    if (this.developer.status().enabled) items.push({ key: 'testingWarning', section: 'maintenance' });
    return items;
  });

  ngOnInit(): void { void this.refresh(); }
  ngOnDestroy(): void { this.stopped = true; }
  text(key: string): string { return this.i18n.text('admin.health.' + key); }

  async refresh(): Promise<void> {
    if (this.busy() || this.stopped) return;
    this.pending.set(new Set(this.checks.map(check => check.id)));
    this.failed.set(new Set());
    this.health.set(null); this.camera.set(null); this.printer.set(null); this.delivery.set(null);
    await Promise.all([
      this.read('database', firstValueFrom(this.http.get<Health>('/api/health/ready').pipe(timeout(20000))), value => this.health.set(value)),
      this.read('camera', this.api.cameraSettings(), value => this.camera.set(value)),
      this.read('printer', this.api.printerSettings(), value => this.printer.set(value)),
      this.read('delivery', this.qr.qrSettings(), value => this.delivery.set(value)),
    ]);
    if (!this.stopped) this.updatedAt.set(new Date().toISOString());
  }

  private async read<T>(check: Check, request: Promise<T>, apply: (value: T) => void): Promise<void> {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const value = await Promise.race([request, new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Health check timed out')), 20000);
      })]);
      if (!this.stopped) apply(value);
    } catch (error) {
      if (this.stopped) return;
      // Readiness deliberately uses HTTP 503 for a known database/storage failure.
      const health = error instanceof HttpErrorResponse ? error.error as Partial<Health> | null : null;
      if (check === 'database' && health && ['ready', 'unavailable'].includes(health.database ?? '') && ['ready', 'unavailable'].includes(health.storage ?? '')) {
        this.health.set(health as Health);
      } else this.failed.update(current => new Set([...current, check]));
    } finally {
      clearTimeout(deadline);
      if (!this.stopped) this.pending.update(current => { const next = new Set(current); next.delete(check); return next; });
    }
  }

  state(check: Check): 'checking' | 'ready' | 'warning' | 'unknown' | 'configured' {
    if (this.pending().has(check)) return 'checking';
    if (this.failed().has(check)) return 'unknown';
    if (check === 'database') return !this.health() ? 'unknown' : this.health()!.database === 'ready' ? 'ready' : 'warning';
    if (check === 'camera') return !this.camera() ? 'unknown' : this.camera()!.state === 'ready' && this.camera()!.capture && this.camera()!.active_camera ? 'ready' : 'warning';
    if (check === 'printer') return !this.printer() ? 'unknown' : this.printer()!.printer && this.printer()!.capabilities && !this.printer()!.detail ? 'ready' : 'warning';
    const delivery = this.delivery();
    if (!delivery) return 'unknown';
    if (delivery.mode === 'local') return 'configured';
    return delivery.mode === 'google-drive' && delivery.connection.state === 'authorized' ? 'ready' : 'warning';
  }

  status(check: Check): string {
    const state = this.state(check);
    if (state === 'checking' || state === 'unknown') return this.text(state);
    if (check === 'camera' && this.camera()) return this.camera()!.state === 'ready' && state === 'warning' ? this.text('attention') : this.i18n.text('admin.state.' + this.camera()!.state);
    if (check === 'printer' && state === 'ready') return this.text('driverAvailable');
    if (check === 'delivery' && this.delivery()?.mode === 'google-drive') return this.i18n.text('qr.connection.' + this.delivery()!.connection.state);
    return this.text(state === 'warning' ? 'attention' : state === 'configured' ? 'configured' : 'available');
  }
}
