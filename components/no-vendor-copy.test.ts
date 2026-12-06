import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ED-25: user-facing UI copy is storage-neutral. No component or page may
 * mention Vercel in a string (code comments and imports are fine).
 */
function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsxFiles(full);
    return full.endsWith('.tsx') && !full.includes('.test.') ? [full] : [];
  });
}

function stripCode(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !/^\s*import\s/.test(l))
    .map((l) => l.replace(/(^|\s)\/\/.*$/, ''))
    .join('\n');
}

describe('no vendor names in UI copy (ED-25)', () => {
  it('components/ and app/ have no "Vercel" in strings', () => {
    const root = path.resolve(__dirname, '..');
    const offenders = [
      ...tsxFiles(path.join(root, 'components')),
      ...tsxFiles(path.join(root, 'app')),
    ]
      .filter((f) => /vercel/i.test(stripCode(readFileSync(f, 'utf8'))))
      .map((f) => path.relative(root, f));
    expect(offenders).toEqual([]);
  });
});
