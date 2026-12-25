import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCENT_IDS } from './theme';

const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');

/** Returns the declaration body of the first rule whose selector matches exactly. */
function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g');
  const bodies: string[] = [];
  for (const m of css.matchAll(re)) bodies.push(m[1]);
  expect(bodies.length, `rule ${selector}`).toBeGreaterThan(0);
  return bodies.join('\n');
}

function token(body: string, name: string): string {
  const m = body.match(new RegExp(`--lx-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  expect(m, `--lx-${name}`).not.toBeNull();
  return (m as RegExpMatchArray)[1].toLowerCase();
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(h.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function accentSelector(accent: string, mode: 'light' | 'dark'): string {
  if (accent === 'lavender') return mode === 'dark' ? 'html.dark' : ':root';
  return mode === 'dark' ? `html.dark[data-accent='${accent}']` : `html[data-accent='${accent}']`;
}

function accentBody(accent: string, mode: 'light' | 'dark'): string {
  // Lavender lives in the base blocks plus a dedicated accent block; join all matching rules.
  if (accent === 'lavender') {
    const blocks = mode === 'dark' ? ['html.dark'] : [':root'];
    return blocks.map(ruleBody).join('\n');
  }
  return ruleBody(accentSelector(accent, mode));
}

describe('UI-12 accent contrast (WCAG AA)', () => {
  it('computes WCAG 2.1 contrast ratios correctly for reference pairs', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  for (const accent of ACCENT_IDS) {
    for (const mode of ['light', 'dark'] as const) {
      it(`${accent} / ${mode}: accent-ink is >= 4.5:1 on accent and accent-hover`, () => {
        const body = accentBody(accent, mode);
        const fill = token(body, 'accent');
        const hover = token(body, 'accent-hover');
        const ink = token(body, 'accent-ink');
        for (const name of ['accent-soft', 'accent-border', 'accent-ring', 'accent-text']) {
          expect(body, `${accent}/${mode} defines --lx-${name}`).toContain(`--lx-${name}:`);
        }
        expect(contrastRatio(ink, fill), `${accent}/${mode} ink on accent`).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(
          contrastRatio(ink, hover),
          `${accent}/${mode} ink on accent-hover`,
        ).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('uses a neutral graphite base in dark mode and a neutral white base in light mode', () => {
    const light = ruleBody(':root');
    const dark = ruleBody('html.dark');
    expect(token(light, 'surface')).toBe('#ffffff');
    expect(token(light, 'canvas')).toBe('#f7f7f8');
    expect(token(dark, 'canvas')).toBe('#121212');
    expect(token(dark, 'surface')).toBe('#18181a');
    const neutral = (hex: string) => {
      const h = hex.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      return Math.max(r, g, b) - Math.min(r, g, b) <= 12;
    };
    for (const name of [
      'ink',
      'ink-muted',
      'canvas',
      'surface',
      'surface-subtle',
      'surface-hover',
      'line',
      'line-strong',
      'sidebar',
    ]) {
      expect(neutral(token(light, name)), `light --lx-${name} is neutral`).toBe(true);
      expect(neutral(token(dark, name)), `dark --lx-${name} is neutral`).toBe(true);
    }
  });
});
