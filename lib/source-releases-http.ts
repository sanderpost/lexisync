import { NextResponse } from 'next/server';
import { apiError } from '@/lib/api';
import { rateLimit } from '@/lib/rate-limit';
import { SourceReleaseError } from '@/lib/source-releases';

/** SR-02: map service errors to the v1 error envelope; anything else propagates. */
export function releaseErrorResponse(err: unknown): NextResponse {
  if (err instanceof SourceReleaseError) {
    return apiError(err.code, err.message, err.status, err.details);
  }
  throw err;
}

/** Same per-org write budget as the other v1 write routes. */
export async function releaseWriteLimit(orgId: string): Promise<NextResponse | null> {
  const ok = (await rateLimit({ key: `v1write:${orgId}`, limit: 300, windowMs: 3_600_000 })).ok;
  return ok ? null : apiError('rate_limited', 'Too many writes', 429);
}

/** Parse a JSON object body; null when invalid. */
export async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Validate a `keys` payload: key ids or { namespace, identifier }. Undefined when absent. */
export function parseKeySelectors(
  raw: unknown,
): (string | { namespace: string; identifier: string })[] | undefined | null {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) return null;
  const out: (string | { namespace: string; identifier: string })[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    } else if (
      item &&
      typeof item === 'object' &&
      typeof (item as { namespace?: unknown }).namespace === 'string' &&
      typeof (item as { identifier?: unknown }).identifier === 'string'
    ) {
      const k = item as { namespace: string; identifier: string };
      out.push({ namespace: k.namespace, identifier: k.identifier });
    } else {
      return null;
    }
  }
  return out;
}

/** Release names travel in the URL path and may be percent-encoded. */
export function decodeReleaseName(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * SR-03: optional `release` from the JSON body or the `?release=` query param (body wins).
 * undefined when not requested.
 */
export function releaseFromRequest(req: Request, body?: Record<string, unknown> | null): unknown {
  const fromBody = body ? body.release : undefined;
  if (
    fromBody !== undefined &&
    fromBody !== null &&
    !(typeof fromBody === 'string' && !fromBody.trim())
  ) {
    return fromBody;
  }
  try {
    return new URL(req.url).searchParams.get('release') ?? undefined;
  } catch {
    return undefined;
  }
}

/** SR-03: legacy (non-v1) error shape `{ error: string, code }` for SourceReleaseError. */
export function legacyReleaseErrorResponse(err: unknown): NextResponse {
  if (err instanceof SourceReleaseError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  throw err;
}
