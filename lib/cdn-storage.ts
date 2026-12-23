import { createHash } from 'crypto';
import { mkdir, writeFile, access, readFile } from 'fs/promises';
import path from 'path';
import {
  blobHashPath,
  blobLanguagesPath,
  blobTagPath,
  publicCdnBase,
  appCdnSliceUrl,
  appCdnLanguagesUrl,
} from '@/lib/cdn-paths';

export type CdnSliceMeta = {
  tagUrl: string;
  hashUrl: string;
  contentHash: string;
  bytes: number;
  pathname: string;
  hashPathname: string;
};

export {
  blobTagPath,
  blobHashPath,
  blobLanguagesPath,
  publicCdnBase,
  appCdnSliceUrl,
  appCdnLanguagesUrl,
};

export type CdnStorageDriver = 'blob' | 'fs';

export function cdnStorageDriver(): CdnStorageDriver {
  const explicit = (process.env.CDN_STORAGE || '').toLowerCase();
  if (explicit === 'fs' || explicit === 'local' || explicit === 'filesystem') return 'fs';
  if (explicit === 'blob' || explicit === 'vercel') return 'blob';
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  return 'fs';
}

export function cdnDataDir(): string {
  return (
    process.env.CDN_DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), 'data', 'cdn')
  );
}

/** Public base used to build absolute URLs that the CDN proxy can fetch. */
function storagePublicBase(): string {
  if (cdnStorageDriver() === 'blob') {
    return (process.env.BLOB_PUBLIC_BASE_URL || '').replace(/\/$/, '');
  }
  // Self-hosted: files served by this app under /api/cdn-files/*
  const app =
    process.env.INTERNAL_APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://127.0.0.1:3000';
  return `${app.replace(/\/$/, '')}/api/cdn-files`;
}

export function hashJson(data: unknown): string {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  return createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 24);
}

async function putFs(pathname: string, body: string): Promise<{ url: string }> {
  const full = path.join(/*turbopackIgnore: true*/ cdnDataDir(), pathname);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, body, 'utf8');
  const base = storagePublicBase();
  return { url: `${base}/${pathname}` };
}

async function putBlob(
  pathname: string,
  body: string,
  cacheControlMaxAge: number,
): Promise<{ url: string }> {
  const { put } = await import('@vercel/blob');
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new Error(
      'BLOB_READ_WRITE_TOKEN is not set — configure blob storage or set CDN_STORAGE=fs',
    );
  }
  const blob = await put(pathname, body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge,
    token,
  });
  return { url: blob.url };
}

/**
 * Write a published slice:
 * 1) immutable hash object
 * 2) floating tag object
 */
export async function putCdnSlice(opts: {
  projectId: string;
  version: string;
  languageCode: string;
  namespace: string;
  data: Record<string, string>;
  variantSlug?: string;
}): Promise<CdnSliceMeta> {
  const body = JSON.stringify(opts.data);
  const contentHash = hashJson(body);
  const bytes = Buffer.byteLength(body, 'utf8');

  const hashPathname = blobHashPath(
    opts.projectId,
    opts.version,
    opts.languageCode,
    opts.namespace,
    contentHash,
    opts.variantSlug,
  );
  const tagPathname = blobTagPath(
    opts.projectId,
    opts.version,
    opts.languageCode,
    opts.namespace,
    opts.variantSlug,
  );

  const driver = cdnStorageDriver();
  let hashBlob: { url: string };
  let tagBlob: { url: string };
  if (driver === 'fs') {
    hashBlob = await putFs(hashPathname, body);
    tagBlob = await putFs(tagPathname, body);
  } else {
    hashBlob = await putBlob(hashPathname, body, 31536000);
    tagBlob = await putBlob(tagPathname, body, 0);
  }

  return {
    tagUrl: tagBlob.url,
    hashUrl: hashBlob.url,
    contentHash,
    bytes,
    pathname: tagPathname,
    hashPathname,
  };
}

export async function putCdnLanguages(opts: {
  projectId: string;
  version: string;
  payload: unknown;
  variantSlug?: string;
}) {
  const body = JSON.stringify(opts.payload);
  const pathname = blobLanguagesPath(opts.projectId, opts.version, opts.variantSlug);
  const driver = cdnStorageDriver();
  const blob = driver === 'fs' ? await putFs(pathname, body) : await putBlob(pathname, body, 0);
  return { url: blob.url, pathname };
}

export async function blobExists(pathname: string): Promise<boolean> {
  try {
    if (cdnStorageDriver() === 'fs') {
      await access(path.join(/*turbopackIgnore: true*/ cdnDataDir(), pathname));
      return true;
    }
    const { head } = await import('@vercel/blob');
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    await head(pathname, token ? { token } : undefined);
    return true;
  } catch {
    return false;
  }
}

/** Read local CDN object (Docker/fs driver). */
export async function readCdnFile(pathname: string): Promise<Buffer | null> {
  try {
    const full = path.join(/*turbopackIgnore: true*/ cdnDataDir(), pathname);
    return await readFile(full);
  } catch {
    return null;
  }
}
