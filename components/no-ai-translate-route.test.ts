import { readdir, readFile, stat } from 'fs/promises';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * The per-request AI translate route was removed in 0479a06; AI now runs as
 * Intelligence jobs. No client or server code may call it again (ED-1).
 */
const ROOT = path.resolve(__dirname, '..');
const DEAD_ROUTE = ['/api', 'ai', 'translate'].join('/');

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of await readdir(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if ((await stat(full)).isDirectory()) out.push(...(await walk(full)));
    else if (/\.(ts|tsx|mdx?)$/.test(name)) out.push(full);
  }
  return out;
}

describe('removed AI translate route', () => {
  it('is not referenced anywhere in app, components, lib or the docs site', async () => {
    const dirs = ['app', 'components', 'lib', 'site/src'].map((d) => path.join(ROOT, d));
    const hits: string[] = [];
    for (const dir of dirs) {
      for (const file of await walk(dir)) {
        if ((await readFile(file, 'utf8')).includes(DEAD_ROUTE)) {
          hits.push(path.relative(ROOT, file));
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
