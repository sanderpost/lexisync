import { describe, expect, it } from 'vitest';
import {
  aiReadyText,
  bulkResultText,
  conflictTitleText,
  findingMessage,
  jobStartedText,
  noAttentionText,
  originLabel,
  publishCountsText,
  selectionLongText,
  shortcutGroupLabel,
  shortcutLabel,
  spaceKeyName,
  suggestionLabel,
  variantName,
  variantTabText,
  withChord,
} from './format';
import { makeT } from '../test/i18n';

const nl = makeT('nl');
const en = makeT('en');

const sug = (o: Omit<Parameters<typeof suggestionLabel>[1], 'score'> & { score?: number }) => ({
  score: 0,
  ...o,
});

describe('format helpers (ED-28), Dutch and English', () => {
  it('withChord / space key name', () => {
    expect(withChord('Add key', 'Alt+N')).toBe('Add key (Alt+N)');
    expect([spaceKeyName(nl), spaceKeyName(en)]).toEqual(['Spatie', 'Space']);
  });

  it('origin labels; unknown origins are shown as they are', () => {
    expect([originLabel(nl, 'memory'), originLabel(en, 'memory')]).toEqual([
      'vertaalgeheugen',
      'translation memory',
    ]);
    expect(originLabel(en, 'human')).toBe('manual');
    expect(originLabel(en, 'future-origin')).toBe('future-origin');
  });

  it('bulk result, with and without skipped parts', () => {
    expect(bulkResultText(nl, 3, 0)).toBe('3 bijgewerkt.');
    expect(bulkResultText(nl, 3, 2, 1)).toBe(
      '3 bijgewerkt, 1 overgeslagen wegens fouten, 2 overgeslagen.',
    );
    expect(bulkResultText(en, 3, 2, 1)).toBe('3 updated, 1 skipped because of errors, 2 skipped.');
    expect(bulkResultText(en, 0, 1)).toBe('0 updated, 1 skipped.');
  });

  it('job started: plural, and the skipped note inside the sentence', () => {
    expect(jobStartedText(en, 1, 0)).toBe('AI translate started for 1 translation.');
    expect(jobStartedText(en, 5, 2)).toBe(
      'AI translate started for 5 translations (2 skipped: already translated).',
    );
    expect(jobStartedText(nl, 1, 0)).toBe('AI vertalen gestart voor 1 vertaling.');
    expect(jobStartedText(nl, 5, 2)).toBe(
      'AI vertalen gestart voor 5 vertalingen (2 overgeslagen: al vertaald).',
    );
  });

  it('AI ready notice, nothing-to-review notice, conflict title', () => {
    expect(aiReadyText(en, null)).toBe('The AI suggestion is in Assist.');
    expect(aiReadyText(nl, 3)).toBe('AI-voorstel staat in Assist als 3 (Alt+3).');
    expect(noAttentionText(en, 'nl', false)).toBe('Nothing left that needs attention in nl.');
    expect(noAttentionText(en, 'nl', true)).not.toBe(noAttentionText(en, 'nl', false));
    expect(noAttentionText(nl, 'nl', true)).toContain('nl');
    expect(conflictTitleText(en, 'Sam')).toContain('Sam changed this translation');
    expect(conflictTitleText(en, null)).toContain('Someone else');
    expect(conflictTitleText(nl, null)).toContain('Iemand anders');
  });

  it('variants, publish counts and selection text with plurals', () => {
    expect([variantName(en, ''), variantName(en, 'male'), variantName(en, 'female')]).toEqual([
      'base',
      'masculine',
      'feminine',
    ]);
    expect(variantTabText(nl, 'nl', 'female')).toBe('nl: variant vrouwelijk');
    expect(publishCountsText(en, 120, 1)).toBe('120 published · 1 draft held back');
    expect(publishCountsText(en, 120, 3)).toBe('120 published · 3 drafts held back');
    expect(publishCountsText(nl, 120, 3)).toBe('120 gepubliceerd · 3 concepten niet');
    expect(selectionLongText(en, 1, 1)).toBe('1 translation selected (1 key)');
    expect(selectionLongText(en, 4, 2)).toBe('4 translations selected (2 keys)');
    expect(selectionLongText(nl, 4, 2)).toBe('4 vertalingen geselecteerd (2 keys)');
  });

  it('finding messages for every code, both languages', () => {
    const cases: [Parameters<typeof findingMessage>[1], string, string][] = [
      [
        { code: 'placeholder_mismatch', params: { missing: ['{{a}}'], extra: ['{b}'] } },
        'Plaatshouders wijken af van de bron (ontbreekt: {{a}}; extra: {b})',
        'Placeholders differ from the source (missing: {{a}}; extra: {b})',
      ],
      [
        { code: 'placeholder_mismatch', params: { missing: ['{{a}}'] } },
        '(ontbreekt: {{a}})',
        '(missing: {{a}})',
      ],
      [
        { code: 'placeholder_mismatch', params: { extra: ['{b}'] } },
        '(extra: {b})',
        '(extra: {b})',
      ],
      [
        { code: 'placeholder_mismatch' },
        'Plaatshouders wijken af van de bron ()',
        'Placeholders differ from the source ()',
      ],
      [{ code: 'invalid_message_syntax' }, 'niet in balans', 'not balanced'],
      [{ code: 'missing_plural_form' }, 'Meervoudsvorm ontbreekt', 'Plural form is missing'],
      [{ code: 'markup_mismatch' }, 'HTML-tags', 'HTML tags'],
      [{ code: 'leading_whitespace' }, 'Begint met een spatie', 'Starts with a space'],
      [{ code: 'trailing_whitespace' }, 'Eindigt met een spatie', 'Ends with a space'],
      [{ code: 'double_space' }, 'Dubbele spatie', 'Double space'],
      [
        { code: 'line_breaks', params: { source: 2, value: 1 } },
        '(bron 2, vertaling 1)',
        '(source 2, translation 1)',
      ],
      [{ code: 'line_breaks' }, '(bron 0, vertaling 0)', '(source 0, translation 0)'],
      [
        { code: 'end_punctuation', params: { sourceEnd: '.' } },
        'Eindigt niet met "." zoals de bron',
        'Does not end with "." like the source',
      ],
      [
        { code: 'end_punctuation', params: { value: '!' } },
        'Eindigt met "!", de bron niet',
        'Ends with "!", the source does not',
      ],
      [
        { code: 'end_punctuation' },
        'Eindigt met "", de bron niet',
        'Ends with "", the source does not',
      ],
      [
        { code: 'icu_plural_categories', params: { lang: 'pl', categories: ['few', 'many'] } },
        'categorieën voor pl: few, many',
        'categories for pl: few, many',
      ],
      [
        { code: 'icu_plural_categories', params: { lang: 'ja', categories: ['other'] } },
        'categorie voor ja: other',
        'a category for ja: other',
      ],
      [{ code: 'icu_plural_categories' }, 'categorieën voor : ', 'categories for : '],
      [
        { code: 'over_length', params: { over: 1, max: 3 } },
        '1 teken te lang (max 3)',
        '1 character too long (max 3)',
      ],
      [{ code: 'over_length' }, '0 tekens te lang (max 0)', '0 characters too long (max 0)'],
      [
        { code: 'glossary_required', params: { source: 'cart', target: 'wagen' } },
        'vertalen als "wagen"',
        'as "wagen"',
      ],
      [
        { code: 'glossary_required' },
        'Glossary: "" vertalen als ""',
        'Glossary: translate "" as ""',
      ],
      [
        { code: 'glossary_forbidden', params: { source: 'x', target: 'y' } },
        'gebruik "y"',
        'use "y"',
      ],
      [
        { code: 'glossary_forbidden', params: { source: 'x' } },
        'Glossary: "x" niet gebruiken',
        'Glossary: do not use "x"',
      ],
      [{ code: 'glossary_forbidden' }, 'Glossary: "" niet gebruiken', 'Glossary: do not use ""'],
    ];
    for (const [f, inNl, inEn] of cases) {
      const f2 = { severity: 'warning' as const, ...f };
      expect(findingMessage(nl, f2), JSON.stringify(f)).toContain(inNl);
      expect(findingMessage(en, f2), JSON.stringify(f)).toContain(inEn);
    }
  });

  it('suggestion titles', () => {
    expect(suggestionLabel(nl, sug({ kind: 'tm', score: 99 }))).toBe('TM 99%');
    expect(suggestionLabel(en, sug({ kind: 'ai' }))).toBe('AI');
    expect(
      suggestionLabel(
        en,
        sug({ kind: 'ai', findings: [{ code: 'double_space', severity: 'warning' }] }),
      ),
    ).toBe('AI');
    expect(
      suggestionLabel(
        en,
        sug({ kind: 'ai', findings: [{ code: 'double_space', severity: 'error' }] }),
      ),
    ).toBe('AI (with error)');
    expect(suggestionLabel(en, sug({ kind: 'duplicate', ref: 'a.b' }))).toBe('Same source: a.b');
    expect(suggestionLabel(nl, sug({ kind: 'duplicate' }))).toBe('Zelfde bron: ');
    expect(suggestionLabel(nl, sug({ kind: 'glossary', ref: 'file' }))).toBe('Glossary: file');
    expect(suggestionLabel(en, sug({ kind: 'glossary' }))).toBe('Glossary: ');
  });

  it('shortcut labels and groups', () => {
    expect(shortcutLabel(en, 'help.open')).toBeTruthy();
    expect(shortcutLabel(en, 'help.open')).not.toBe(shortcutLabel(nl, 'help.open'));
    expect([shortcutGroupLabel(en, 'view'), shortcutGroupLabel(nl, 'view')]).toEqual([
      'View',
      'Weergave',
    ]);
  });
});
