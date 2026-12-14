import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ED-25 / P1-02: user-facing UI copy is vendor-neutral. No component or page
 * may mention "Vercel" or "gateway" in a string (code comments and imports are
 * fine). Locale bundles are checked too.
 */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsxFiles(full);
    return full.endsWith('.tsx') && !full.includes('.test.') ? [full] : [];
  });
}

function localeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return localeFiles(full);
    return /^(en|nl)\.(ts|json)$/.test(name) && /i18n|locales/.test(full) ? [full] : [];
  });
}

const VENDOR = /vercel|gateway/i;

function stripCode(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !/^\s*import\s/.test(l))
    .map((l) => l.replace(/(^|\s)\/\/.*$/, ''))
    .join('\n');
}

describe('no vendor names in UI copy (ED-25, P1-02)', () => {
  it('components/, app/ and locale bundles have no "Vercel" or "gateway" in strings', () => {
    const root = path.resolve(__dirname, '..');
    const offenders = [
      ...tsxFiles(path.join(root, 'components')),
      ...tsxFiles(path.join(root, 'app')),
      ...localeFiles(path.join(root, 'lib')),
    ]
      .filter((f) =>
        VENDOR.test(
          f.endsWith('.json') ? readFileSync(f, 'utf8') : stripCode(readFileSync(f, 'utf8')),
        ),
      )
      .map((f) => path.relative(root, f));
    expect(offenders).toEqual([]);
  });
});
