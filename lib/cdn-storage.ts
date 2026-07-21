import { createHash } from 'crypto';
import { put, head } from '@vercel/blob';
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

export function hashJson(data: unknown): string {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  return createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 24);
}

/**
 * Write a published slice to Blob:
 * 1) immutable hash object (1y cache)
 * 2) floating tag object (overwritten each publish)
 *
 * Note: Vercel Blob may floor cacheControlMaxAge; the Edge CDN proxy sets
 * Cache-Control: max-age=0, must-revalidate on tag responses for instant updates.
 */
export async function putCdnSlice(opts: {
  projectId: string;
  version: string;
  languageCode: string;
  namespace: string;
  data: Record<string, string>;
}): Promise<CdnSliceMeta> {
  const body = JSON.stringify(opts.data);
  const contentHash = hashJson(body);
  const bytes = Buffer.byteLength(body, 'utf8');

  const hashPathname = blobHashPath(
    opts.projectId,
    opts.version,
    opts.languageCode,
    opts.namespace,
    contentHash
  );
  const tagPathname = blobTagPath(
    opts.projectId,
    opts.version,
    opts.languageCode,
    opts.namespace
  );

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new Error('BLOB_READ_WRITE_TOKEN is not set — create a Vercel Blob store');
  }

  const hashBlob = await put(hashPathname, body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 31536000,
    token,
  });

  const tagBlob = await put(tagPathname, body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 0,
    token,
  });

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
}) {
  const body = JSON.stringify(opts.payload);
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is not set');

  const pathname = blobLanguagesPath(opts.projectId, opts.version);
  const blob = await put(pathname, body, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 0,
    token,
  });
  return { url: blob.url, pathname };
}

export async function blobExists(pathname: string): Promise<boolean> {
  try {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    await head(pathname, token ? { token } : undefined);
    return true;
  } catch {
    return false;
  }
}
