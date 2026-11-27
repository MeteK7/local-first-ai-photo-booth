import { inject, Injectable, OnDestroy, signal } from '@angular/core';
import { Api, CreativeResult } from '../shared/api';

@Injectable()
export class CreativePreviewCache implements OnDestroy {
  private readonly api = inject(Api);
  readonly urls = signal<ReadonlyMap<string, string>>(new Map());
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly pending = new Map<string, AbortController>();
  private readonly waiting: CreativeResult[] = [];
  private active = 0;
  private destroyed = false;

  key(result: CreativeResult): string { return result.kind + ':' + result.id; }

  warm(result: CreativeResult, priority = false): void {
    if (this.destroyed || result.state !== 'completed' || typeof URL.createObjectURL !== 'function') return;
    const key = this.key(result);
    if (this.urls().has(key) || this.pending.has(key)) return;
    const index = this.waiting.findIndex(item => this.key(item) === key);
    if (index >= 0) {
      if (!priority) return;
      this.waiting.splice(index, 1);
    }
    if (priority) this.waiting.unshift(result);
    else this.waiting.push(result);
    this.drain();
  }

  private drain(): void {
    while (!this.destroyed && this.active < 2 && this.waiting.length) {
      void this.load(this.waiting.shift()!);
    }
  }

  private async load(result: CreativeResult): Promise<void> {
    const key = this.key(result), controller = new AbortController();
    this.pending.set(key, controller);
    ++this.active;
    let url: string | undefined;
    try {
      const response = await fetch(this.api.creativeUrl(result, 'preview'), {
        credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) return;
      const blob = await response.blob();
      if (this.destroyed) return;
      url = URL.createObjectURL(blob);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (this.destroyed) return;
      this.images.set(key, image);
      this.urls.update(urls => new Map([...urls, [key, url!]]));
      url = undefined;
    } catch {
      // A missed preload falls back to the existing authenticated preview URL.
    } finally {
      if (url) URL.revokeObjectURL(url);
      this.pending.delete(key);
      --this.active;
      this.drain();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.waiting.length = 0;
    for (const controller of this.pending.values()) controller.abort();
    for (const url of this.urls().values()) URL.revokeObjectURL(url);
    this.images.clear();
    this.urls.set(new Map());
  }
}
