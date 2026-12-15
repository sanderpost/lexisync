import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  ROLES,
  allowedLanguages,
  can,
  isLanguageScoped,
  matrixRows,
  normalizeLanguageList,
  normalizeRole,
  principalFrom,
  scopesAllowedFor,
  type Action,
  type Role,
} from './permissions';

/** The matrix written out by hand: every role x action pair is pinned here and in the docs. */
const EXPECTED: Record<Role, Action[]> = {
  owner: [...ACTIONS],
  admin: ACTIONS.filter((a) => a !== 'org.delete'),
  manager: [
    'read',
    'comment',
    'translate',
    'review',
    'keys.write',
    'publish',
    'project.manage',
    'tasks.manage',
    'apikeys.manage',
  ],
  developer: ['read', 'comment', 'translate', 'keys.write', 'publish', 'apikeys.manage'],
  translator: ['read', 'comment', 'translate'],
  reviewer: ['read', 'comment', 'review'],
  viewer: ['read'],
};

describe('roles x actions (P2-02)', () => {
  it('every role may do exactly its actions (language-scoped roles with an assigned language)', () => {
    for (const role of ROLES) {
      const p = principalFrom(role, ['nl']);
      for (const action of ACTIONS) {
        expect(can(p, action, 'nl'), role + ' ' + action).toBe(EXPECTED[role].includes(action));
      }
    }
  });

  it('translators and reviewers only work in their languages', () => {
    const t = principalFrom('translator', ['nl', 'de-DE']);
    expect(can(t, 'translate', 'nl')).toBe(true);
    expect(can(t, 'translate', 'NL')).toBe(true);
    expect(can(t, 'translate', 'de-de')).toBe(true);
    expect(can(t, 'translate', 'fr')).toBe(false);
    expect(can(t, 'translate')).toBe(true);
    expect(can(t, 'review', 'nl')).toBe(false);
    const r = principalFrom('reviewer', ['fr']);
    expect(can(r, 'review', 'fr')).toBe(true);
    expect(can(r, 'review', 'nl')).toBe(false);
    expect(can(r, 'translate', 'fr')).toBe(false);
    // no languages assigned: no access to any language
    expect(can(principalFrom('translator', []), 'translate')).toBe(false);
    expect(can(principalFrom('translator'), 'translate', 'nl')).toBe(false);
    expect(can({ role: 'reviewer', languages: null }, 'review')).toBe(false);
    // other roles ignore the language list
    expect(can(principalFrom('developer', []), 'translate', 'xx')).toBe(true);
    expect(can(principalFrom('manager'), 'review', 'xx')).toBe(true);
    expect(allowedLanguages(t, 'translate', ['en', 'nl', 'fr', 'de-DE'])).toEqual(['nl', 'de-DE']);
    expect(allowedLanguages(principalFrom('viewer'), 'translate', ['en'])).toEqual([]);
  });

  it('the legacy role member counts as manager; unknown or missing roles have no rights', () => {
    expect(normalizeRole('member')).toBe('manager');
    expect(normalizeRole('owner')).toBe('owner');
    expect(normalizeRole('mystery')).toBeNull();
    expect(normalizeRole(null)).toBeNull();
    expect(normalizeRole(undefined)).toBeNull();
    expect(can(principalFrom('member'), 'project.manage')).toBe(true);
    expect(can(principalFrom('member'), 'members.manage')).toBe(false);
    for (const action of ACTIONS) {
      expect(can(principalFrom('mystery'), action)).toBe(false);
      expect(can({ role: null }, action)).toBe(false);
    }
    expect(isLanguageScoped(null)).toBe(false);
    expect(isLanguageScoped('translator')).toBe(true);
    expect(isLanguageScoped('manager')).toBe(false);
  });

  it('an API credential never gets more scopes than its creator may use', () => {
    expect(scopesAllowedFor(principalFrom('owner'))).toEqual([
      'read',
      'mcp',
      'source:write',
      'translation:write',
      'publish',
    ]);
    expect(scopesAllowedFor(principalFrom('developer'))).toEqual([
      'read',
      'mcp',
      'source:write',
      'translation:write',
      'publish',
    ]);
    expect(scopesAllowedFor(principalFrom('translator', ['nl']))).toEqual([
      'read',
      'mcp',
      'translation:write',
    ]);
    expect(scopesAllowedFor(principalFrom('translator', []))).toEqual(['read', 'mcp']);
    expect(scopesAllowedFor(principalFrom('reviewer', ['nl']))).toEqual(['read', 'mcp']);
    expect(scopesAllowedFor(principalFrom('viewer'))).toEqual(['read', 'mcp']);
    expect(scopesAllowedFor(principalFrom('mystery'))).toEqual([]);
  });

  it('cleans up language lists', () => {
    expect(normalizeLanguageList(undefined)).toEqual([]);
    expect(normalizeLanguageList(null)).toEqual([]);
    expect(normalizeLanguageList([' nl ', 'NL', 'pt-BR', 'zh-Hant-TW'])).toEqual([
      'nl',
      'pt-BR',
      'zh-Hant-TW',
    ]);
    expect(normalizeLanguageList('nl')).toBeNull();
    expect(normalizeLanguageList(['n'])).toBeNull();
    expect(normalizeLanguageList(['nl_NL'])).toBeNull();
    expect(normalizeLanguageList([1])).toBeNull();
    expect(normalizeLanguageList(Array(201).fill('nl'))).toBeNull();
  });

  it('the documentation shows the same matrix', () => {
    const doc = readFileSync(path.resolve(__dirname, '../docs/roles-and-permissions.md'), 'utf8');
    for (const row of matrixRows()) {
      const line = doc.split('\n').find((l) => l.startsWith('| ' + row.action + ' |'));
      expect(line, row.action).toBeTruthy();
      const cells = line!
        .split('|')
        .slice(2, 2 + ROLES.length)
        .map((c) => c.trim());
      expect(cells, row.action).toEqual(ROLES.map((r) => (row.roles.includes(r) ? 'yes' : '')));
    }
    expect(matrixRows().find((r) => r.action === 'org.delete')!.roles).toEqual(['owner']);
  });
});
