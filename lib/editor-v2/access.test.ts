import { describe, expect, it } from 'vitest';
import { principalFrom, ROLES } from '@/lib/permissions';
import { FULL_ACCESS, canEditLanguage, canReviewLanguage, editorAccess } from './access';

describe('editor access (P2-02)', () => {
  it('unrestricted roles edit every language; the source needs the right to edit keys', () => {
    for (const role of ['owner', 'admin', 'manager']) {
      const a = editorAccess(principalFrom(role));
      expect(a, role).toEqual({ translate: '*', review: '*', source: true });
    }
    expect(editorAccess(principalFrom('developer'))).toEqual({
      translate: '*',
      review: [],
      source: true,
    });
  });

  it('translators and reviewers get their languages; viewers nothing', () => {
    const t = editorAccess(principalFrom('translator', ['nl', 'de-DE']));
    expect(t).toEqual({ translate: ['nl', 'de-DE'], review: [], source: false });
    expect(canEditLanguage(t, 'nl', 'en')).toBe(true);
    expect(canEditLanguage(t, 'DE-de', 'en')).toBe(true);
    expect(canEditLanguage(t, 'fr', 'en')).toBe(false);
    expect(canEditLanguage(t, 'en', 'en')).toBe(false);
    const r = editorAccess(principalFrom('reviewer', ['fr']));
    expect(r).toEqual({ translate: [], review: ['fr'], source: false });
    expect(canReviewLanguage(r, 'fr', 'en')).toBe(true);
    expect(canReviewLanguage(r, 'nl', 'en')).toBe(false);
    expect(canEditLanguage(r, 'fr', 'en')).toBe(false);
    const v = editorAccess(principalFrom('viewer'));
    expect(v).toEqual({ translate: [], review: [], source: false });
    expect(canEditLanguage(v, 'nl', 'en')).toBe(false);
  });

  it('the source language is never reviewed; full access is the default', () => {
    expect(canReviewLanguage(FULL_ACCESS, 'en', 'en')).toBe(false);
    expect(canReviewLanguage(FULL_ACCESS, 'nl', 'en')).toBe(true);
    expect(canEditLanguage(FULL_ACCESS, 'en', 'EN')).toBe(true);
    expect(ROLES.length).toBe(7);
    // an unknown role has no rights at all
    expect(editorAccess(principalFrom('mystery'))).toEqual({
      translate: [],
      review: [],
      source: false,
    });
  });
});
