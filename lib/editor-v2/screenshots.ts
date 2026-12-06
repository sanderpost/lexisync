/**
 * Editor v2 screenshots (ED-18): upload validation by content (magic bytes,
 * not the browser's content type), image size, the highlight rectangle and
 * the private storage path. Pure.
 */
export const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ScreenshotType = (typeof SCREENSHOT_TYPES)[number];

/** Private prefix inside the storage: never served by the public CDN routes. */
export const PRIVATE_PREFIX = '_private';

export type ImageInfo = { type: ScreenshotType; width: number; height: number };
export type Rect = { x: number; y: number; w: number; h: number };

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) =>
  ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

function png(b: Uint8Array): ImageInfo | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24 || !sig.every((v, i) => b[i] === v) || ascii(b, 12, 4) !== 'IHDR') return null;
  return { type: 'image/png', width: u32be(b, 16), height: u32be(b, 20) };
}

function jpeg(b: Uint8Array): ImageInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    // SOF0..SOF15 carry the frame size (C4 DHT, C8 JPG, CC DAC are not frames).
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { type: 'image/jpeg', height: u16be(b, i + 5), width: u16be(b, i + 7) };
    }
    i += 2 + u16be(b, i + 2);
  }
  return null;
}

function webp(b: Uint8Array): ImageInfo | null {
  if (b.length < 30 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8 ') {
    return {
      type: 'image/webp',
      width: (b[26] | (b[27] << 8)) & 0x3fff,
      height: (b[28] | (b[29] << 8)) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    return {
      type: 'image/webp',
      width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
      height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)),
    };
  }
  if (chunk === 'VP8X') {
    return { type: 'image/webp', width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  }
  return null;
}

/** Type and size from the file content; null when not PNG, JPEG or WebP. */
export function imageInfo(b: Uint8Array): ImageInfo | null {
  const info = png(b) ?? jpeg(b) ?? webp(b);
  return info && info.width > 0 && info.height > 0 ? info : null;
}

export type UploadCheck =
  { ok: true; info: ImageInfo } | { ok: false; error: 'too_large' | 'unsupported_type' | 'empty' };

export function checkUpload(b: Uint8Array): UploadCheck {
  if (!b.length) return { ok: false, error: 'empty' };
  if (b.length > SCREENSHOT_MAX_BYTES) return { ok: false, error: 'too_large' };
  const info = imageInfo(b);
  return info ? { ok: true, info } : { ok: false, error: 'unsupported_type' };
}

const EXT: Record<ScreenshotType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export function screenshotPath(projectId: string, id: string, type: ScreenshotType): string {
  return `${PRIVATE_PREFIX}/screenshots/${projectId}/${id}.${EXT[type]}`;
}

/** True for a storage path under the private prefix (the public CDN file route refuses these). */
export function isPrivatePath(pathname: string): boolean {
  return pathname.split('/').filter((s) => s && s !== '.')[0] === PRIVATE_PREFIX;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/**
 * Highlight rectangle as fractions of the image: null clears it, undefined
 * is "not given"; anything else invalid is an error.
 */
export function parseRect(raw: unknown): Rect | null | undefined | { error: string } {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const o = raw as Record<string, unknown>;
  const nums = ['x', 'y', 'w', 'h'].map((k) => o?.[k]);
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return { error: 'rect needs numeric x, y, w, h' };
  }
  const [x, y, w, h] = (nums as number[]).map(clamp01);
  const rect = { x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) };
  if (rect.w <= 0 || rect.h <= 0) return { error: 'rect is empty' };
  return rect;
}

/** Rectangle from two drag points (fractions), normalised; null when too small to mean anything. */
export function rectFromDrag(
  a: { x: number; y: number },
  b: { x: number; y: number },
): Rect | null {
  const x = clamp01(Math.min(a.x, b.x));
  const y = clamp01(Math.min(a.y, b.y));
  const w = clamp01(Math.max(a.x, b.x)) - x;
  const h = clamp01(Math.max(a.y, b.y)) - y;
  return w < 0.01 || h < 0.01 ? null : { x, y, w, h };
}

/** What the editor gets for one screenshot (no storage path or blob URL). */
export type ScreenshotDto = {
  id: string;
  width: number;
  height: number;
  contentType: string;
  bytes: number;
  createdAt: string;
  /** Authenticated image URL. */
  url: string;
  /** Highlight for this key (key lists only). */
  rect?: Rect | null;
  /** Number of keys it is linked to (project list only). */
  keyCount?: number;
};

export function screenshotUrl(projectId: string, id: string): string {
  return `/api/projects/${projectId}/screenshots/${id}`;
}

/** A stored rect (Json column) back to a Rect; anything malformed is no highlight. */
export function storedRect(raw: unknown): Rect | null {
  const r = parseRect(raw ?? null);
  return r && !('error' in r) ? r : null;
}
