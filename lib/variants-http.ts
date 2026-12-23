import { NextResponse } from 'next/server';
import { apiError } from '@/lib/api';
import { rateLimit } from '@/lib/rate-limit';
import { VariantError } from '@/lib/variants';

/** Map VariantError to the v1 error envelope; unexpected errors propagate. */
export function variantErrorResponse(err: unknown): NextResponse {
  if (err instanceof VariantError) {
    return apiError(err.code, err.message, err.status, err.details);
  }
  throw err;
}

/** Shared per-org write budget matching other v1 write routes. */
export async function variantWriteLimit(orgId: string): Promise<NextResponse | null> {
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

/** Decode a URL path slug segment cleanly. */
export function decodeVariantSlug(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** VAR-03: legacy (non-v1) error shape `{ error: string, code }` for VariantError. */
export function legacyVariantErrorResponse(err: unknown): NextResponse {
  if (err instanceof VariantError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  throw err;
}
