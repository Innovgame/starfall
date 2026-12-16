import { DEFAULT_BLESSING, THEME_MAP } from '../config/themes';
import type { BlessingConfig, PhotoItem, ThemeId } from '../types';

const DB_NAME = 'celestial-noel-db';
const DB_VERSION = 1;
const STORE_NAME = 'photos';
const MAX_PHOTOS = 25;
const NORMALIZED_SIZE = 768;
const JPEG_QUALITY = 0.9;
const BLESSING_STORAGE_KEY = 'celestial-noel-blessing';

function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && value in THEME_MAP;
}

function decodeBase64UrlToUtf8(base64Url: string): string {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLength);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function sanitizeBlessingPartial(raw: Record<string, unknown>): Partial<BlessingConfig> {
  const out: Partial<BlessingConfig> = {};

  const greetingTitle = raw.g ?? raw.greetingTitle;
  if (typeof greetingTitle === 'string' && greetingTitle.trim()) {
    out.greetingTitle = greetingTitle.trim().slice(0, 64);
  }

  const to = raw.o ?? raw.to;
  if (typeof to === 'string' && to.trim()) {
    out.to = to.trim().slice(0, 48);
  }

  const lines = raw.l ?? raw.lines;
  if (Array.isArray(lines)) {
    const cleaned = lines
      .filter((line): line is string => typeof line === 'string')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 8);
    if (cleaned.length > 0) {
      out.lines = cleaned;
    }
  }

  const sender = raw.s ?? raw.sender;
  if (typeof sender === 'string' && sender.trim()) {
    out.sender = sender.trim().slice(0, 48);
  }

  const fireworkText = raw.f ?? raw.fireworkText;
  if (typeof fireworkText === 'string' && fireworkText.trim()) {
    out.fireworkText = fireworkText.trim().slice(0, 20);
  }

  return out;
}

export function loadBlessing(): BlessingConfig {
  try {
    const raw = window.localStorage.getItem(BLESSING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BLESSING, lines: [...DEFAULT_BLESSING.lines] };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const partial = sanitizeBlessingPartial(parsed);
    return {
      greetingTitle: partial.greetingTitle ?? DEFAULT_BLESSING.greetingTitle,
      to: partial.to ?? DEFAULT_BLESSING.to,
      lines: partial.lines ?? [...DEFAULT_BLESSING.lines],
      sender: partial.sender ?? DEFAULT_BLESSING.sender,
      fireworkText: partial.fireworkText ?? DEFAULT_BLESSING.fireworkText,
    };
  } catch {
    return { ...DEFAULT_BLESSING, lines: [...DEFAULT_BLESSING.lines] };
  }
}

export function saveBlessing(b: BlessingConfig): void {
  try {
    const normalized: BlessingConfig = {
      greetingTitle: b.greetingTitle.trim() || DEFAULT_BLESSING.greetingTitle,
      to: b.to.trim() || DEFAULT_BLESSING.to,
      lines: b.lines.map((l) => l.trim()).filter(Boolean),
      sender: b.sender.trim() || DEFAULT_BLESSING.sender,
      fireworkText: b.fireworkText.trim() || DEFAULT_BLESSING.fireworkText,
    };
    if (normalized.lines.length === 0) {
      normalized.lines = [...DEFAULT_BLESSING.lines];
    }
    window.localStorage.setItem(BLESSING_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export function resetBlessing(): BlessingConfig {
  const fresh: BlessingConfig = {
    ...DEFAULT_BLESSING,
    lines: [...DEFAULT_BLESSING.lines],
  };
  try {
    window.localStorage.removeItem(BLESSING_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return fresh;
}

export function readSharedConfigFromHash(): {
  blessing?: Partial<BlessingConfig>;
  theme?: ThemeId;
} | null {
  try {
    const hash = window.location.hash || '';
    const match = hash.match(/share=([A-Za-z0-9\-_]+)/);
    if (!match || !match[1]) return null;

    const decodedJson = decodeBase64UrlToUtf8(match[1]);
    const payload = JSON.parse(decodedJson) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object') return null;

    const result: { blessing?: Partial<BlessingConfig>; theme?: ThemeId } = {};

    const rawTheme = payload.t ?? payload.theme;
    if (isValidThemeId(rawTheme)) {
      result.theme = rawTheme;
    }

    const blessingSource =
      payload.blessing && typeof payload.blessing === 'object'
        ? (payload.blessing as Record<string, unknown>)
        : payload;

    const blessing = sanitizeBlessingPartial(blessingSource);
    if (Object.keys(blessing).length > 0) {
      result.blessing = blessing;
    }

    return result.theme || result.blessing ? result : null;
  } catch {
    return null;
  }
}

export class PhotoStore {
  private readonly dbName = DB_NAME;
  private readonly storeName = STORE_NAME;
  private readonly maxPhotos = MAX_PHOTOS;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private memoryFallback: PhotoItem[] = [];

  private openDb(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }

      try {
        const request = indexedDB.open(this.dbName, DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName, { keyPath: 'id' });
          }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  public async loadAll(): Promise<PhotoItem[]> {
    const db = await this.openDb();
    if (!db) {
      return [...this.memoryFallback].sort((a, b) => a.createdAt - b.createdAt);
    }

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.getAll();

        req.onsuccess = () => {
          const items = (req.result as PhotoItem[]) ?? [];
          items.sort((a, b) => a.createdAt - b.createdAt);
          this.memoryFallback = items;
          resolve(items);
        };
        req.onerror = () => resolve([...this.memoryFallback]);
      } catch {
        resolve([...this.memoryFallback]);
      }
    });
  }

  public async addFiles(files: FileList | File[]): Promise<PhotoItem[]> {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (list.length === 0) {
      return this.loadAll();
    }

    const existing = await this.loadAll();
    const remainingSlots = Math.max(0, this.maxPhotos - existing.length);
    if (remainingSlots === 0) {
      return existing;
    }

    const selected = list.slice(0, remainingSlots);
    const created: PhotoItem[] = [];

    for (let i = 0; i < selected.length; i++) {
      const file = selected[i];
      try {
        const dataUrl = await this.normalizeImageFile(file);
        const item: PhotoItem = {
          id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 9)}_${i}`,
          name: file.name || `Memory ${existing.length + i + 1}`,
          dataUrl,
          createdAt: Date.now() + i,
        };
        created.push(item);
      } catch {
        // Skip unreadable/corrupted image files without interrupting batch
      }
    }

    if (created.length === 0) {
      return existing;
    }

    const db = await this.openDb();
    if (!db) {
      this.memoryFallback = [...existing, ...created].slice(0, this.maxPhotos);
      return [...this.memoryFallback];
    }

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        for (const item of created) {
          store.put(item);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });

    return this.loadAll();
  }

  public async remove(id: string): Promise<PhotoItem[]> {
    const db = await this.openDb();
    if (!db) {
      this.memoryFallback = this.memoryFallback.filter((item) => item.id !== id);
      return [...this.memoryFallback];
    }

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });

    return this.loadAll();
  }

  public async clear(): Promise<void> {
    this.memoryFallback = [];
    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        store.clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  private async normalizeImageFile(file: File): Promise<string> {
    const canvas = document.createElement('canvas');
    canvas.width = NORMALIZED_SIZE;
    canvas.height = NORMALIZED_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    ctx.fillStyle = '#080a12';
    ctx.fillRect(0, 0, NORMALIZED_SIZE, NORMALIZED_SIZE);

    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        try {
          this.drawCenterCropped(ctx, bitmap, bitmap.width, bitmap.height, NORMALIZED_SIZE);
          return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
        } finally {
          bitmap.close();
        }
      } catch {
        // Fall through to HTMLImageElement loader
      }
    }

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to decode image'));
        image.src = objectUrl;
      });
      this.drawCenterCropped(
        ctx,
        img,
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        NORMALIZED_SIZE
      );
      return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  private drawCenterCropped(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    size: number
  ): void {
    const side = Math.min(srcW, srcH);
    const sx = (srcW - side) * 0.5;
    const sy = (srcH - side) * 0.5;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
  }
}
