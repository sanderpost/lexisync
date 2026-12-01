#!/usr/bin/env node
// Pagefind (Starlight search) is generated only by `astro build`.
// Fail the build if the index is missing so a broken search never ships.
import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const required = [
  'pagefind/pagefind-entry.json',
  'pagefind/pagefind.js',
  'pagefind/pagefind-ui.js',
];
const missing = [];
for (const rel of required) {
  try {
    await access(path.join(dist, rel));
  } catch {
    missing.push(rel);
  }
}
if (missing.length) {
  console.error('assert-pagefind: search index missing after build:');
  for (const m of missing) console.error(' -', m);
  process.exit(1);
}
console.log('assert-pagefind: ok (dist/pagefind is present)');
