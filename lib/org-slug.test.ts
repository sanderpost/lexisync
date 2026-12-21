import { describe, expect, it } from 'vitest';
import {
  ORG_SLUG_MAX_LENGTH,
  generateUniqueOrgSlug,
  sanitizeOrgSlug,
  validateOrgSlug,
} from './org-slug';

describe('lib/org-slug', () => {
  describe('sanitizeOrgSlug', () => {
    it('lowercases and kebab-cases organization names', () => {
      expect(sanitizeOrgSlug('VeiligWerk B.V.')).toBe('veiligwerk-b-v');
      expect(sanitizeOrgSlug('  Acme   Corp!! ')).toBe('acme-corp');
      expect(sanitizeOrgSlug('Café München')).toBe('cafe-munchen');
    });

    it('falls back to org for empty or punctuation-only names', () => {
      expect(sanitizeOrgSlug('')).toBe('org');
      expect(sanitizeOrgSlug('   ---   ')).toBe('org');
      expect(sanitizeOrgSlug('🚀✨')).toBe('org');
    });

    it('pads single-character sanitized slugs to meet minimum length', () => {
      expect(sanitizeOrgSlug('X')).toBe('x-org');
    });

    it('truncates slugs to ORG_SLUG_MAX_LENGTH without trailing hyphens', () => {
      const long = 'a'.repeat(62) + '-bbb';
      const result = sanitizeOrgSlug(long);
      expect(result.length).toBeLessThanOrEqual(ORG_SLUG_MAX_LENGTH);
      expect(result.endsWith('-')).toBe(false);
    });
  });

  describe('validateOrgSlug', () => {
    it('accepts valid lowercase kebab-case slugs', () => {
      expect(validateOrgSlug('acme')).toEqual({ ok: true, slug: 'acme' });
      expect(validateOrgSlug('veilig-werk-2026')).toEqual({ ok: true, slug: 'veilig-werk-2026' });
      expect(validateOrgSlug('  ab  ')).toEqual({ ok: true, slug: 'ab' });
    });

    it('rejects missing, too short, too long, and malformed slugs', () => {
      expect(validateOrgSlug('')).toEqual({ ok: false, code: 'required' });
      expect(validateOrgSlug('   ')).toEqual({ ok: false, code: 'required' });
      expect(validateOrgSlug(null)).toEqual({ ok: false, code: 'required' });
      expect(validateOrgSlug('a')).toEqual({ ok: false, code: 'too_short' });
      expect(validateOrgSlug('a'.repeat(64))).toEqual({ ok: false, code: 'too_long' });
      expect(validateOrgSlug('Acme')).toEqual({ ok: false, code: 'invalid_format' });
      expect(validateOrgSlug('acme_corp')).toEqual({ ok: false, code: 'invalid_format' });
      expect(validateOrgSlug('acme--corp')).toEqual({ ok: false, code: 'invalid_format' });
      expect(validateOrgSlug('-acme')).toEqual({ ok: false, code: 'invalid_format' });
      expect(validateOrgSlug('acme-')).toEqual({ ok: false, code: 'invalid_format' });
      expect(validateOrgSlug('acme corp')).toEqual({ ok: false, code: 'invalid_format' });
    });
  });

  describe('generateUniqueOrgSlug', () => {
    it('returns the sanitized base slug when unused', async () => {
      const slug = await generateUniqueOrgSlug('My Team', async () => false);
      expect(slug).toBe('my-team');
    });

    it('appends -2, -3 on collisions', async () => {
      const taken = new Set(['my-team', 'my-team-2']);
      const slug = await generateUniqueOrgSlug('My Team', async (c) => taken.has(c));
      expect(slug).toBe('my-team-3');
    });

    it('respects ORG_SLUG_MAX_LENGTH even when adding a collision suffix', async () => {
      const base = 'a'.repeat(ORG_SLUG_MAX_LENGTH);
      const taken = new Set([base]);
      const slug = await generateUniqueOrgSlug(base, async (c) => taken.has(c));
      expect(slug.length).toBeLessThanOrEqual(ORG_SLUG_MAX_LENGTH);
      expect(slug.endsWith('-2')).toBe(true);
    });
  });
});
