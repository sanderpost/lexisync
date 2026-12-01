import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DOC_SECTIONS, DOC_GROUPS, getDocSection, getVisibleDocSections } from './docs';

describe('docs catalog', () => {
  const prev = { ...process.env };

  afterEach(() => {
    process.env = { ...prev };
  });

  it('has unique slugs and known groups', () => {
    const slugs = DOC_SECTIONS.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const groupIds = new Set(DOC_GROUPS.map((g) => g.id));
    for (const s of DOC_SECTIONS) {
      expect(groupIds.has(s.group)).toBe(true);
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.description.length).toBeGreaterThan(0);
    }
  });

  it('getDocSection finds by slug and returns null for unknown', () => {
    expect(getDocSection('get-started')?.slug).toBe('get-started');
    expect(getDocSection('nope')).toBeNull();
  });

  it('exposes every section (no pricing/billing sections)', () => {
    const visible = getVisibleDocSections();
    expect(visible.some((s) => (s.slug as string) === 'plans')).toBe(false);
    expect(visible.some((s) => (s.slug as string) === 'billing')).toBe(false);
    expect(visible.some((s) => s.slug === 'get-started')).toBe(true);
  });
});
