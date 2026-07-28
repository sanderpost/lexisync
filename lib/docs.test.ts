import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  DOC_SECTIONS,
  DOC_GROUPS,
  getDocSection,
  getVisibleDocSections,
} from './docs';

describe('docs catalog', () => {
  const prev = { ...process.env };

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_FEATURE_PRICING;
    delete process.env.FEATURE_PRICING;
  });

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

  it('hides pricing sections when pricing flag is off', () => {
    process.env.FEATURE_PRICING = 'false';
    const visible = getVisibleDocSections();
    expect(visible.some((s) => s.slug === 'plans')).toBe(false);
    expect(visible.some((s) => s.slug === 'billing')).toBe(false);
    expect(visible.some((s) => s.slug === 'get-started')).toBe(true);
  });

  it('shows pricing sections when pricing flag is on', () => {
    process.env.FEATURE_PRICING = 'true';
    const visible = getVisibleDocSections();
    expect(visible.some((s) => s.slug === 'plans')).toBe(true);
    expect(visible.some((s) => s.slug === 'billing')).toBe(true);
    expect(visible.length).toBe(DOC_SECTIONS.length);
  });
});
