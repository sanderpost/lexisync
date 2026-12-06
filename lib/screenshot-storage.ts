import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import { cdnDataDir, cdnStorageDriver } from '@/lib/cdn-storage';

/**
 * ED-18 screenshot storage on the existing cdn-storage drivers, kept out of
 * the public CDN:
 * - fs: files under `<CDN_DATA_DIR>/_private/…` (same persisted volume);
 *   /api/cdn-files refuses `_private/` paths.
 * - blob: Vercel Blob. A store is either public or private, and the CDN store
 *   is public, so SCREENSHOT_BLOB_ACCESS picks the mode (default `public`:
 *   the pathname gets a random suffix and its URL is never handed out).
 *   SCREENSHOT_BLOB_READ_WRITE_TOKEN may point at a separate private store
 *   (recommended), otherwise BLOB_READ_WRITE_TOKEN is used.
 * Images are only served through the authenticated screenshot route.
 */
export function screenshotBlobAccess(): 'public' | 'private' {
  return (process.env.SCREENSHOT_BLOB_ACCESS || '').toLowerCase() === 'private'
    ? 'private'
    : 'public';
}

function blobToken(): string {
  const token = process.env.SCREENSHOT_BLOB_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new Error(
      'BLOB_READ_WRITE_TOKEN is not set — configure blob storage or set CDN_STORAGE=fs',
    );
  }
  return token;
}

function fsPath(pathname: string): string {
  return path.join(/*turbopackIgnore: true*/ cdnDataDir(), pathname);
}

/** Stores the image; returns the pathname to keep in Screenshot.path. */
export async function putScreenshot(
  pathname: string,
  body: Uint8Array,
  contentType: string,
): Promise<string> {
  if (cdnStorageDriver() === 'fs') {
    const full = fsPath(pathname);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
    return pathname;
  }
  const { put } = await import('@vercel/blob');
  const blob = await put(pathname, Buffer.from(body), {
    access: screenshotBlobAccess(),
    addRandomSuffix: true,
    contentType,
    token: blobToken(),
  });
  return blob.pathname;
}

/** The stored image, or null when it is missing. */
export async function readScreenshot(pathname: string): Promise<Uint8Array | null> {
  try {
    if (cdnStorageDriver() === 'fs') return new Uint8Array(await readFile(fsPath(pathname)));
    const { get } = await import('@vercel/blob');
    const res = await get(pathname, { access: screenshotBlobAccess(), token: blobToken() });
    if (!res || res.statusCode !== 200) return null;
    return new Uint8Array(await new Response(res.stream).arrayBuffer());
  } catch {
    return null;
  }
}
