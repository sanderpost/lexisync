/**
 * Key metadata (Editor v2 ED-7): description, maxLength, tags.
 *
 * Editor-only context. Never part of the CDN payload. Validation is shared by
 * the dashboard routes, /api/v1/.../keys and /api/sync.
 */

export const DESCRIPTION_MAX = 1000;
export const MAX_LENGTH_LIMIT = 100_000;
export const TAG_MAX = 40;
export const TAGS_MAX = 20;

export type KeyMetadata = {
  description?: string | null;
  maxLength?: number | null;
  tags?: string[];
};

export type KeyMetadataResult = { ok: true; value: KeyMetadata } | { ok: false; error: string };

/**
 * Parse optional metadata fields from an untrusted body. Only fields that are
 * present are returned (partial update). `null` or an empty description
 * clears it; `null` maxLength clears the limit; tags are trimmed, deduped and
 * lower-cased.
 */
export function parseKeyMetadata(input: unknown): KeyMetadataResult {
  if (input === undefined || input === null) return { ok: true, value: {} };
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'metadata must be an object' };
  }
  const body = input as Record<string, unknown>;
  const value: KeyMetadata = {};

  if ('description' in body && body.description !== undefined) {
    const d = body.description;
    if (d === null) value.description = null;
    else if (typeof d !== 'string') return { ok: false, error: 'description must be a string' };
    else if (d.length > DESCRIPTION_MAX) {
      return { ok: false, error: `description must be at most ${DESCRIPTION_MAX} characters` };
    } else value.description = d.trim() || null;
  }

  if ('maxLength' in body && body.maxLength !== undefined) {
    const m = body.maxLength;
    if (m === null) value.maxLength = null;
    else if (typeof m !== 'number' || !Number.isInteger(m)) {
      return { ok: false, error: 'maxLength must be an integer' };
    } else if (m < 1 || m > MAX_LENGTH_LIMIT) {
      return { ok: false, error: `maxLength must be between 1 and ${MAX_LENGTH_LIMIT}` };
    } else value.maxLength = m;
  }

  if ('tags' in body && body.tags !== undefined) {
    const t = body.tags;
    if (t === null) value.tags = [];
    else if (!Array.isArray(t) || t.some((x) => typeof x !== 'string')) {
      return { ok: false, error: 'tags must be an array of strings' };
    } else {
      const tags = [...new Set((t as string[]).map((x) => x.trim().toLowerCase()).filter(Boolean))];
      if (tags.some((x) => x.length > TAG_MAX)) {
        return { ok: false, error: `each tag must be at most ${TAG_MAX} characters` };
      }
      if (tags.length > TAGS_MAX) return { ok: false, error: `at most ${TAGS_MAX} tags` };
      value.tags = tags;
    }
  }

  return { ok: true, value };
}

export function hasKeyMetadata(meta: KeyMetadata): boolean {
  return meta.description !== undefined || meta.maxLength !== undefined || meta.tags !== undefined;
}

/** Public shape returned by the APIs (always all three fields). */
export function keyMetadataOut(key: {
  description?: string | null;
  maxLength?: number | null;
  tags?: string[] | null;
}): { description: string | null; maxLength: number | null; tags: string[] } {
  return {
    description: key.description ?? null,
    maxLength: key.maxLength ?? null,
    tags: key.tags ?? [],
  };
}
