#!/usr/bin/env node
/**
 * Read coverage/coverage-summary.json and write badges/coverage.svg
 * Colour bands: red <70, yellow <90, green >=90, bright green at 100.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const summaryPath = path.join(root, 'coverage', 'coverage-summary.json');
const outDir = path.join(root, 'badges');
const outPath = path.join(outDir, 'coverage.svg');

if (!fs.existsSync(summaryPath)) {
  console.error('Missing coverage/coverage-summary.json — run: npm run test:coverage');
  process.exit(1);
}

const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
const pct = Number(summary.total?.lines?.pct ?? 0);
const label = 'coverage';
const value = `${pct.toFixed(pct % 1 === 0 ? 0 : 1)}%`;

function colorFor(p) {
  if (p >= 100) return '#4c1'; // bright green
  if (p >= 90) return '#97ca00';
  if (p >= 70) return '#dfb317';
  if (p >= 50) return '#fe7d37';
  return '#e05d44';
}

const color = colorFor(pct);
// Approximate widths for shields-style badge
const labelW = 62;
const valueW = 44 + (value.length > 3 ? 6 : 0);
const totalW = labelW + valueW;

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r"><rect width="${totalW}" height="20" rx="3" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelW}" height="20" fill="#555"/>
    <rect x="${labelW}" width="${valueW}" height="20" fill="${color}"/>
    <rect width="${totalW}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="110">
    <text aria-hidden="true" x="${(labelW / 2) * 10}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${(labelW - 10) * 10}">${label}</text>
    <text x="${(labelW / 2) * 10}" y="140" transform="scale(.1)" fill="#fff" textLength="${(labelW - 10) * 10}">${label}</text>
    <text aria-hidden="true" x="${(labelW + valueW / 2) * 10}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${(valueW - 10) * 10}">${value}</text>
    <text x="${(labelW + valueW / 2) * 10}" y="140" transform="scale(.1)" fill="#fff" textLength="${(valueW - 10) * 10}">${value}</text>
  </g>
</svg>
`;

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outPath, svg);
// Also write a machine-readable pct for CI
fs.writeFileSync(
  path.join(outDir, 'coverage.json'),
  JSON.stringify({ lines: pct, label: value }, null, 2) + '\n',
);
console.log(`Wrote ${outPath} (${value})`);
