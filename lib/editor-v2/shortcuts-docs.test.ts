import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SHORTCUTS, formatCombo } from './shortcuts';

/**
 * The shortcut table in the docs site (site/src/content/docs/editor/shortcuts.mdx)
 * is written by hand. This keeps it honest: every combo in the registry must
 * appear in it, for Windows/Linux and for macOS.
 */
const DOC = path.resolve(__dirname, '../../site/src/content/docs/editor/shortcuts.mdx');
const doc = readFileSync(DOC, 'utf8').replace(/Spatie/g, 'Space');

describe('docs: editor shortcuts page', () => {
  for (const s of SHORTCUTS) {
    for (const combo of s.keys) {
      it(`${s.id} ${combo}`, () => {
        for (const mac of [false, true]) {
          const shown = formatCombo(combo, mac).replace(/Spatie/g, 'Space');
          expect(doc, `${s.id}: ${shown}`).toContain('`' + shown + '`');
        }
      });
    }
  }
});
