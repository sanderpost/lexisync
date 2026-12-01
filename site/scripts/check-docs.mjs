#!/usr/bin/env node
/**
 * Content + internal-link checks for the LexiSync docs site.
 * Run after `npm run build` so dist/ exists for link checking.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = path.join(root, 'src/content/docs');
const distDir = path.join(root, 'dist');

const errors = [];

/** Phrases that must not appear in published docs (subscription / hosted-SaaS leftover). */
const FORBIDDEN = [
  /\bhosted SaaS\b/i,
  /sign up at lexisync\.app/i,
  /create an account at lexisync\.app/i,
  /upgrade to pro/i,
  /€\s*4\.99/i,
  /stripe checkout/i,
  /customer portal/i,
  /\bfree and pro\b/i,
  /\bpro plan\b/i,
  /\bfree plan\b/i,
  /subject to plan limits/i,
];

/**
 * Files allowed to mention removed billing/pricing env var *names*
 * so operators know not to set them.
 */
const REMOVED_VAR_FILES = new Set([
  'self-hosting/configuration.mdx',
  'self-hosting/configuration.md',
]);

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

function rel(file, from = docsDir) {
  return path.relative(from, file).split(path.sep).join('/');
}

const docs = (await walk(docsDir)).filter((f) => /\.(md|mdx)$/.test(f));

for (const file of docs) {
  const text = await readFile(file, 'utf8');
  const name = rel(file);
  for (const re of FORBIDDEN) {
    if (re.test(text)) {
      const m = text.match(re);
      errors.push(`${name}: forbidden phrase "${m?.[0]}"`);
    }
  }
  if (!REMOVED_VAR_FILES.has(name)) {
    if (/\bSTRIPE_/.test(text) || /\bFEATURE_PRICING\b/.test(text)) {
      errors.push(`${name}: mentions billing env vars (only allowed on the configuration page)`);
    }
  }
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

if (await exists(distDir)) {
  const htmlFiles = (await walk(distDir)).filter((f) => f.endsWith('.html'));
  const hrefRe = /(?:href|src)="([^"]+)"/g;
  for (const file of htmlFiles) {
    const html = await readFile(file, 'utf8');
    const dir = path.dirname(file);
    let m;
    while ((m = hrefRe.exec(html))) {
      let href = m[1];
      if (
        href.startsWith('http://') ||
        href.startsWith('https://') ||
        href.startsWith('mailto:') ||
        href.startsWith('data:') ||
        href.startsWith('javascript:') ||
        href.startsWith('#')
      ) {
        continue;
      }
      const hash = href.indexOf('#');
      if (hash >= 0) href = href.slice(0, hash);
      if (!href) continue;
      const target = href.startsWith('/')
        ? path.join(distDir, href.replace(/\/$/, '/index.html'))
        : path.resolve(dir, href);
      // Try the path as-is, as a directory with index.html, and without trailing slash.
      const candidates = [
        target,
        target.endsWith('.html') ? target : `${target}.html`,
        path.join(target, 'index.html'),
      ];
      const ok = await Promise.any(candidates.map((c) => exists(c).then((e) => (e ? c : Promise.reject())))).catch(
        () => null,
      );
      if (!ok) {
        errors.push(`${rel(file, distDir)}: broken internal link ${m[1]}`);
      }
    }
  }
} else {
  console.warn('dist/ not found — skipping link check (run npm run build first)');
}

if (errors.length) {
  console.error(`check-docs: ${errors.length} problem(s)`);
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}

console.log(`check-docs: ok (${docs.length} pages)`);
