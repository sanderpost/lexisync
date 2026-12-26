import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyAllow, scanSource, type Allow } from '../test/hardcoded-scan';

const root = path.resolve(__dirname, '../../..');
const isSource = (f: string) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f);
const list = (dir: string) =>
  readdirSync(path.join(root, dir))
    .filter(isSource)
    .map((f) => `${dir}/${f}`);

/**
 * Everything that renders editor copy. The v1 grid (editor-grid, editor-inspector,
 * editor-toolbar) and the v1 CatalogEditor use the dashboard namespace with
 * `defaultValue` (remote CDN catalogs) and are not v2 copy.
 */
const V1 = new Set([
  'components/editor/editor-grid.tsx',
  'components/editor/editor-inspector.tsx',
  'components/editor/editor-toolbar.tsx',
]);
const FILES = [
  ...list('components/editor').filter((f) => !V1.has(f)),
  ...list('lib/editor-v2'),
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
];

/** Reviewed exceptions: prose-looking text that is not user-facing copy. */
const ALLOW: readonly Allow[] = [
  {
    file: 'components/project-cdn-panel.tsx',
    includes: '/cdn/…',
    reason: 'public CDN route literal, language-neutral',
  },
  {
    file: 'components/project-overview-dashboard.tsx',
    includes: 'npx lexisync sync',
    reason: 'CLI command literal, language-neutral',
  },
  {
    file: 'components/editor/add-key-dialog.tsx',
    includes: 'home.title',
    reason: 'example key identifier, language-neutral',
  },
  {
    file: 'components/editor/use-catalog.ts',
    includes: 'Network error',
    reason: 'thrown-error fallback shown after the localized “load failed” label',
  },
  ...[
    'Source language',
    'Target language',
    'Description',
    'Maximum length',
    'Plural category',
    'Placeholders that must',
    'Neighbouring keys',
    'Translate the source text',
    'Source text:',
  ].map((includes) => ({
    file: 'lib/editor-v2/ai-assist.ts',
    includes,
    reason: 'prompt sent to the AI model (always English), not UI copy',
  })),
  {
    file: 'lib/editor-v2/comments.ts',
    includes: 'body or resolved required',
    reason: 'API validation error (developer-facing); the UI shows its own message',
  },
  {
    file: 'lib/editor-v2/screenshots.ts',
    includes: 'rect is empty',
    reason: 'API validation error (developer-facing); the UI shows its own message',
  },
  {
    file: 'lib/editor-v2/plurals.ts',
    includes: 'en',
    reason: 'Intl.PluralRules fallback locale for an unknown language code',
  },
];

describe('hard-coded user-facing strings (ED-28 heuristic)', () => {
  it('scans a meaningful set of files', () => {
    expect(FILES.length).toBeGreaterThan(40);
  });

  it('finds no hard-coded copy in the editor sources', () => {
    const found = FILES.flatMap((f) =>
      applyAllow(scanSource(f, readFileSync(path.join(root, f), 'utf8')), ALLOW),
    );
    expect(found.map((x) => `${x.file}:${x.line} [${x.rule}] ${x.text}`)).toEqual([]);
  });

  describe('the scanner itself', () => {
    const rules = (src: string) => scanSource('x.tsx', src).map((f) => f.rule);
    it('flags JSX text, attributes, announcers, locales and sentences', () => {
      expect(rules('const a = <p>Opgeslagen</p>;')).toEqual(['jsx-text']);
      expect(rules('const a = <b aria-label="Kruimelpad" />;')).toEqual(['attribute']);
      expect(rules('const a = <b title={`Open ${x}`} />;')).toEqual(['attribute']);
      expect(rules("setAnnouncement('Opgeslagen');")).toEqual(['announcer']);
      expect(rules("window.confirm('Weet je het zeker?');")).toEqual(['announcer']);
      expect(rules("d.toLocaleString('nl-NL');")).toEqual(['locale']);
      expect(rules("new Intl.DateTimeFormat('nl');")).toEqual(['locale']);
      expect(rules("const m = 'Er is iets misgegaan';")).toEqual(['sentence']);
      expect(rules("const m = 'Saved the new key';")).toEqual(['sentence']);
      expect(rules('const m = `Gepubliceerd ${n} sleutels`;')).toEqual(['sentence']);
    });
    it('ignores code: keys, class names, comparisons, imports, t() calls', () => {
      expect(
        rules(
          [
            "import x from 'some thing';",
            'const a = <div className="flex items-center gap-2 text-sm" data-testid="row-findings" role="status" />;',
            "const b = k === 'needs review';",
            "const c = t('help.title');",
            "const d = <b aria-label={t('x')} title={label} />;",
            "const e = document.querySelector('[data-nav-item] button');",
            "const f = { 'x-key': 1 };",
            "const g = '{{count}}';",
            "const h = 'ab';",
            "const i = 'Mod+Shift+K';",
            "const j = <p>{'  '}</p>;",
            "type T = 'a b c';",
          ].join('\n'),
        ),
      ).toEqual([]);
    });
    it('respects the allow-list', () => {
      const f = scanSource('x.ts', "const m = 'Er is iets misgegaan';");
      const allow = (file: string) => [{ file, includes: 'iets misgegaan', reason: 'test' }];
      expect(applyAllow(f, allow('x.ts'))).toEqual([]);
      expect(applyAllow(f, allow('y.ts'))).toEqual(f);
    });
  });
});
