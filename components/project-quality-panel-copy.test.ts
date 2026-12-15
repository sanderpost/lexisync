import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { EDITOR_NS, editorResources } from '@/lib/editor-v2/i18n';
import { glossaryInflectionText } from './quality-issue-copy';

/**
 * The quality panel reads the "check glossary term" issue text from the
 * bundled editor namespace, so it is Dutch without a published catalog.
 */
describe('glossary_inflection quality issue copy', () => {
  async function make(lng: string) {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng,
      fallbackLng: 'en',
      resources: editorResources,
      ns: [EDITOR_NS],
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    });
    return i18n;
  }

  const meta = { terms: [{ expected: 'Afrekenen', found: 'Afrekening' }] };

  it('is English in en and Dutch in nl, with the term values filled in', async () => {
    const en = await make('en');
    const nl = await make('nl');
    expect(glossaryInflectionText(en.t.bind(en) as never, meta)).toBe(
      'Check glossary term: "Afrekenen" → "Afrekening"',
    );
    expect(glossaryInflectionText(nl.t.bind(nl) as never, meta)).toBe(
      'Controleer glossaryterm: "Afrekenen" → "Afrekening"',
    );
  });

  it('returns null without term details so the stored message is shown', async () => {
    const nl = await make('nl');
    expect(glossaryInflectionText(nl.t.bind(nl) as never, null)).toBeNull();
    expect(glossaryInflectionText(nl.t.bind(nl) as never, { terms: [] })).toBeNull();
  });
});
