import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { diffLocales, flattenCopy, vars } from '../test/locale-diff';
import { SHORTCUTS } from '../shortcuts';
import { EDITOR_NS, editorResources } from './index';
import { en } from './en';
import { nl } from './nl';

const root = path.resolve(__dirname, '../../..');
const EN = flattenCopy(en);
const NL = flattenCopy(nl);

describe('editor copy: EN and NL are complete and equal in shape (ED-28)', () => {
  it('every key exists in both locales, with the same {{variables}} and no empty values', () => {
    // Fails with one line per problem, e.g. `nl: missing key "bulkBar.approve"`.
    expect([...diffLocales(EN, NL, 'nl'), ...diffLocales(NL, EN, 'en')].sort()).toEqual([]);
    expect(Object.keys(EN).sort()).toEqual(Object.keys(NL).sort());
    expect(Object.values(EN).every((v) => v.trim())).toBe(true);
  });

  it('has a meaningful size and is registered as the `editor` namespace', () => {
    expect(Object.keys(EN).length).toBeGreaterThan(300);
    expect(editorResources.en[EDITOR_NS]).toBe(en);
    expect(editorResources.nl[EDITOR_NS]).toBe(nl);
  });

  it('plural keys come as _one/_other pairs in both locales (and only those suffixes)', () => {
    for (const lng of [EN, NL]) {
      const plural = Object.keys(lng).filter((k) => /_(zero|one|two|few|many|other)$/.test(k));
      expect(plural.length).toBeGreaterThan(10);
      for (const k of plural) {
        const base = k.replace(/_[a-z]+$/, '');
        expect([`${base}_one` in lng, `${base}_other` in lng]).toEqual([true, true]);
        expect(k).toMatch(/_(one|other)$/);
      }
    }
  });

  it('the checker catches a key missing in either locale (and other drift)', () => {
    const drop = (o: Record<string, string>, k: string) =>
      Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));
    const key = Object.keys(EN)[0];
    expect(diffLocales(EN, drop(NL, key), 'nl')).toEqual([`nl: missing key "${key}"`]);
    expect(diffLocales(NL, drop(EN, key), 'en')).toEqual([`en: missing key "${key}"`]);
    expect(diffLocales(drop(EN, key), NL, 'nl')).toEqual([`nl: unknown key "${key}"`]);
    expect(diffLocales({ a: 'Hi {{name}}' }, { a: 'Hoi' }, 'nl')).toEqual([
      'nl: "a" uses {{}} but the reference uses {{name}}',
    ]);
    expect(diffLocales({ a: 'x' }, { a: '  ' }, 'nl')).toEqual(['nl: empty value for "a"']);
  });

  it('every shortcut and group has a label in both locales', () => {
    for (const s of SHORTCUTS) {
      const [a, b] = s.id.split('.');
      expect(typeof (en.shortcuts as Record<string, Record<string, string>>)[a]?.[b]).toBe(
        'string',
      );
      expect(typeof (nl.shortcuts as Record<string, Record<string, string>>)[a]?.[b]).toBe(
        'string',
      );
      expect(en.shortcutGroups[s.group]).toBeTruthy();
      expect(nl.shortcutGroups[s.group]).toBeTruthy();
    }
    const ids = new Set(SHORTCUTS.map((s) => s.id));
    const labelled = Object.keys(EN)
      .filter((k) => k.startsWith('shortcuts.'))
      .map((k) => k.slice('shortcuts.'.length));
    expect(labelled.filter((k) => !ids.has(k as never)).sort()).toEqual([]);
  });
});

/** The v1 grid uses the dashboard namespace (`defaultValue` + CDN catalogs), not this copy. */
const V1 = new Set(['editor-grid.tsx', 'editor-inspector.tsx', 'editor-toolbar.tsx']);

/** Every `t('…')` / `et('…')` / `` t(`a.${x}`) `` in the editor sources. */
function usedKeys(): { literal: Map<string, string>; prefixes: Map<string, string> } {
  const files = [
    ...readdirSync(path.join(root, 'components/editor'))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !V1.has(f))
      .map((f) => `components/editor/${f}`),
    'components/project-nav-tree.tsx',
    'components/publish-notice.tsx',
    'components/project-layout-chrome.tsx',
    'components/project-releases-panel.tsx',
    'components/source-releases-panel.tsx',
    'components/project-variants-workspace.tsx',
    'components/project-overview-dashboard.tsx',
    'components/project-connect-snippets.tsx',
    'components/my-tasks.tsx',
    'components/operations-center.tsx',
    'components/project-cdn-panel.tsx',
    'components/project-quality-panel.tsx',
    'components/quality-issue-copy.ts',
    'lib/editor-v2/i18n/format.ts',
    'lib/editor-v2/shortcuts.ts',
    'lib/editor-v2/live-checks.ts',
    'lib/editor-v2/glossary.ts',
  ];
  const literal = new Map<string, string>();
  const prefixes = new Map<string, string>();
  for (const f of files) {
    const text = readFileSync(path.join(root, f), 'utf8');
    const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && /^(t|et)$/.test(n.expression.getText())) {
        const a = n.arguments[0];
        if (a && ts.isStringLiteralLike(a)) literal.set(a.text, f);
        else if (a && ts.isTemplateExpression(a)) prefixes.set(a.head.text, f);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  // Keys passed around as data (maps of literal key names) count as used too.
  const all = files.map((f) => readFileSync(path.join(root, f), 'utf8')).join('\n');
  for (const k of Object.keys(EN)) {
    const base = k.replace(/_(zero|one|two|few|many|other)$/, '');
    const quoted = ["'", '"', '`'].some((q) => all.includes(`${q}${base}${q}`));
    if (!literal.has(base) && quoted) {
      literal.set(base, 'data');
    }
  }
  return { literal, prefixes };
}

describe('editor copy: keys in the code and keys in the files agree (ED-28)', () => {
  const { literal, prefixes } = usedKeys();
  const base = (k: string) => k.replace(/_(zero|one|two|few|many|other)$/, '');
  const known = new Set(Object.keys(EN).map(base));

  it('every key the components pass to t() exists in EN and NL', () => {
    const missing = [...literal.keys()].filter((k) => !known.has(k));
    expect(missing).toEqual([]);
    expect(literal.size).toBeGreaterThan(150);
  });

  it('every dynamic key prefix (t(`group.${x}`)) is a real group in both locales', () => {
    for (const p of prefixes.keys()) {
      expect(
        Object.keys(EN).some((k) => k.startsWith(p)),
        `EN prefix ${p}`,
      ).toBe(true);
      expect(
        Object.keys(NL).some((k) => k.startsWith(p)),
        `NL prefix ${p}`,
      ).toBe(true);
    }
  });

  it('no key is dead: each is used literally, via a dynamic prefix, or by the format helpers', () => {
    const unused = [...known].filter(
      (k) => !literal.has(k) && ![...prefixes.keys()].some((p) => k.startsWith(p)),
    );
    expect(unused).toEqual([]);
  });
});
