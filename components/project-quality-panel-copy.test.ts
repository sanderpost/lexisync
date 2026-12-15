import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { EDITOR_NS, editorResources } from '@/lib/editor-v2/i18n';

/**
 * The quality panel reads the "check glossary term" issue text from the
 * bundled editor namespace, so it is Dutch without a published catalog.
 */
describe('glossary_inflection quality issue copy', () => {
  const vars = { expected: 'Afrekenen', found: 'Afrekening' };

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

  it('is English in en and Dutch in nl, with the term values filled in', async () => {
    expect(
      (await make('en')).t('qualityIssue.glossary_inflection', { ns: EDITOR_NS, ...vars }),
    ).toBe('Check glossary term: "Afrekenen" → "Afrekening"');
    expect(
      (await make('nl')).t('qualityIssue.glossary_inflection', { ns: EDITOR_NS, ...vars }),
    ).toBe('Controleer glossaryterm: "Afrekenen" → "Afrekening"');
  });
});
