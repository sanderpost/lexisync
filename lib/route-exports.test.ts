import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Next.js type-checks route files and rejects any export that is not an HTTP method or a
 * route segment config (the failure shows in `next build --webpack`). Helpers belong in lib/.
 */
const ALLOWED = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
  'runtime',
  'dynamic',
  'dynamicParams',
  'maxDuration',
  'revalidate',
  'fetchCache',
  'preferredRegion',
  'generateStaticParams',
]);

describe('route files', () => {
  it('only export HTTP methods and segment config', () => {
    const root = path.resolve(__dirname, '..');
    const files = globSync('app/**/route.{ts,tsx}', { cwd: root });
    expect(files.length).toBeGreaterThan(50);
    const bad: string[] = [];
    for (const f of files) {
      const src = readFileSync(path.join(root, f), 'utf8');
      for (const m of src.matchAll(
        /^export\s+(?:async\s+)?(?:function|const|let|var|class|enum)\s+(\w+)/gm,
      )) {
        if (!ALLOWED.has(m[1])) bad.push(`${f}: ${m[1]}`);
      }
      for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
        for (const part of m[1].split(',')) {
          const name = part
            .trim()
            .split(/\s+as\s+/)
            .pop()!
            .trim();
          if (name && !ALLOWED.has(name)) bad.push(`${f}: ${name}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
