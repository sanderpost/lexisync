export const ORG_SLUG_MIN_LENGTH = 2;
export const ORG_SLUG_MAX_LENGTH = 63;
export const ORG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type OrgSlugErrorCode = 'required' | 'too_short' | 'too_long' | 'invalid_format';

export type OrgSlugValidationResult =
  { ok: true; slug: string } | { ok: false; code: OrgSlugErrorCode };

function trimHyphens(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === 45) start += 1;
  while (end > start && value.charCodeAt(end - 1) === 45) end -= 1;
  return value.slice(start, end);
}

/**
 * Convert an arbitrary organization name into a lowercase kebab-case slug
 * suitable as a base for uniqueness suffixing.
 */
export function sanitizeOrgSlug(input: string): string {
  const collapsed = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-');
  const normalized = trimHyphens(trimHyphens(collapsed).slice(0, ORG_SLUG_MAX_LENGTH));

  if (!normalized) return 'org';
  if (normalized.length < ORG_SLUG_MIN_LENGTH) return normalized + '-org';
  return normalized;
}

/**
 * Validate a user-supplied organization slug. Requires lowercase kebab-case
 * matching /^[a-z0-9]+(?:-[a-z0-9]+)*$/ with length between 2 and 63 chars.
 */
export function validateOrgSlug(input: unknown): OrgSlugValidationResult {
  if (typeof input !== 'string') {
    return { ok: false, code: 'required' };
  }
  const slug = input.trim();
  if (!slug) {
    return { ok: false, code: 'required' };
  }
  if (slug.length < ORG_SLUG_MIN_LENGTH) {
    return { ok: false, code: 'too_short' };
  }
  if (slug.length > ORG_SLUG_MAX_LENGTH) {
    return { ok: false, code: 'too_long' };
  }
  if (!ORG_SLUG_PATTERN.test(slug)) {
    return { ok: false, code: 'invalid_format' };
  }
  return { ok: true, slug };
}

/**
 * Generate a unique lowercase kebab-case slug from an organization name,
 * appending -2, -3, ... on collision while respecting ORG_SLUG_MAX_LENGTH.
 */
export async function generateUniqueOrgSlug(
  name: string,
  exists: (candidate: string) => Promise<boolean>,
): Promise<string> {
  const base = sanitizeOrgSlug(name);
  if (!(await exists(base))) {
    return base;
  }

  let suffix = 2;
  while (true) {
    const suffixStr = '-' + suffix;
    const maxBase = ORG_SLUG_MAX_LENGTH - suffixStr.length;
    const trimmedBase = trimHyphens(base.slice(0, maxBase)) || 'org';
    const candidate = trimmedBase + suffixStr;
    if (!(await exists(candidate))) {
      return candidate;
    }
    suffix += 1;
  }
}
