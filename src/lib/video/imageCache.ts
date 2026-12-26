import { VideoProjectData } from '../../types';

interface ImageCacheEntry {
  img: HTMLImageElement;
  loaded: boolean;
  failedAt: number | null;
  retries: number;
}

const MAX_CACHE_ENTRIES = 64;
const RETRY_COOLDOWN_MS = 10_000;

export class ImageCache {
  private cache = new Map<string, ImageCacheEntry>();
  private onLoad?: () => void;

  constructor(onLoad?: () => void) {
    this.onLoad = onLoad;
  }

  public setOnLoad(cb?: () => void): void {
    this.onLoad = cb;
  }

  public get(url?: string): HTMLImageElement | null {
    if (!url) return null;
    const existing = this.cache.get(url);
    if (existing) {
      if (existing.loaded) {
        return existing.img;
      }
      // Retry transient failures after cooldown (up to 2 retries)
      if (
        existing.failedAt !== null &&
        existing.retries < 2 &&
        Date.now() - existing.failedAt > RETRY_COOLDOWN_MS
      ) {
        existing.failedAt = null;
        existing.retries += 1;
        existing.img.src = url;
      }
      return null;
    }

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    const entry: ImageCacheEntry = { img, loaded: false, failedAt: null, retries: 0 };
    this.cache.set(url, entry);
    img.onload = () => {
      entry.loaded = true;
      entry.failedAt = null;
      this.onLoad?.();
    };
    img.onerror = () => {
      entry.failedAt = Date.now();
    };
    img.src = url;
    return null;
  }

  public preload(data: VideoProjectData): void {
    this.get(data.avatarUrl);
    for (const m of data.milestones) {
      if (m.imageUrl) this.get(m.imageUrl);
    }
  }

  public async waitForAssets(data: VideoProjectData, timeoutMs = 4500): Promise<void> {
    const urls = Array.from(
      new Set([
        data.avatarUrl,
        ...(data.milestones.map((m) => m.imageUrl).filter(Boolean) as string[]),
      ])
    );
    const promises = urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const existing = this.cache.get(url);
          if (existing && (existing.loaded || existing.failedAt !== null)) {
            return resolve();
          }
          const img = existing?.img || new Image();
          if (!existing) {
            img.crossOrigin = 'anonymous';
            const entry: ImageCacheEntry = { img, loaded: false, failedAt: null, retries: 0 };
            this.cache.set(url, entry);
            img.onload = () => {
              entry.loaded = true;
              resolve();
            };
            img.onerror = () => {
              entry.failedAt = Date.now();
              resolve();
            };
            img.src = url;
          } else {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          }
        })
    );
    await Promise.race([
      Promise.all(promises),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }
}

export const sharedImageCache = new ImageCache();
