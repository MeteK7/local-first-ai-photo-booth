import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Api, CreativeResult } from '../shared/api';
import { CreativePreviewCache } from './creative-preview-cache';

const NativeURL = URL;
const result = (id: string): CreativeResult => ({ id, kind: 'creative', state: 'completed', detail: 'Ready' });
const response = () => ({ ok: true, blob: async () => new Blob(['jpeg'], { type: 'image/jpeg' }) });

describe('Creative preview memory cache', () => {
  const create = vi.fn(), revoke = vi.fn(), decode = vi.fn();
  let fetcher: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    let sequence = 0;
    create.mockReset().mockImplementation(() => 'blob:preview-' + ++sequence);
    revoke.mockReset();
    decode.mockReset().mockResolvedValue(undefined);
    fetcher = vi.fn().mockResolvedValue(response());
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('URL', class extends NativeURL {
      static override createObjectURL = create;
      static override revokeObjectURL = revoke;
    });
    vi.stubGlobal('Image', class { src = ''; decode = decode; });
    TestBed.configureTestingModule({ providers: [CreativePreviewCache, { provide: Api, useValue: {
      creativeUrl: (item: CreativeResult) => '/api/preview/' + item.id,
    } }] });
  });

  afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });

  it('downloads and decodes once before publishing a reusable preview without persistent browser caching', async () => {
    let finish!: () => void;
    decode.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    const cache = TestBed.inject(CreativePreviewCache);
    cache.warm(result('atlas'));
    cache.warm(result('atlas'));
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    expect(cache.urls().size).toBe(0);
    finish();
    await vi.waitFor(() => expect(cache.urls().get('creative:atlas')).toBe('blob:preview-1'));
    cache.warm(result('atlas'));
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith('/api/preview/atlas', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }));
    cache.ngOnDestroy();
    expect(revoke).toHaveBeenCalledWith('blob:preview-1');
    expect(cache.urls().size).toBe(0);
  });

  it('limits concurrent preloads and puts a selected preview ahead of waiting background images', async () => {
    const releases: (() => void)[] = [];
    fetcher.mockImplementation(() => new Promise(resolve => releases.push(() => resolve(response()))));
    const cache = TestBed.inject(CreativePreviewCache);
    for (const id of ['a', 'b', 'c', 'd']) cache.warm(result(id));
    expect(fetcher).toHaveBeenCalledTimes(2);
    cache.warm(result('d'), true);
    releases[0]();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expect(fetcher.mock.calls[2][0]).toBe('/api/preview/d');
    cache.ngOnDestroy();
    for (const release of releases.slice(1)) release();
  });

  it('aborts outstanding loads and revokes a late decode when the photo session closes', async () => {
    let finish!: () => void;
    decode.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    const cache = TestBed.inject(CreativePreviewCache);
    cache.warm(result('atlas'));
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal;
    cache.ngOnDestroy();
    expect(signal.aborted).toBe(true);
    finish();
    await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:preview-1'));
    expect(cache.urls().size).toBe(0);
  });

  it('allows a missed preload to be retried', async () => {
    fetcher.mockRejectedValueOnce(new Error('Temporary preview failure'));
    const cache = TestBed.inject(CreativePreviewCache);
    cache.warm(result('atlas'));
    await vi.waitFor(() => {
      cache.warm(result('atlas'));
      expect(fetcher).toHaveBeenCalledTimes(2);
    });
    await vi.waitFor(() => expect(cache.urls().has('creative:atlas')).toBe(true));
  });
});
