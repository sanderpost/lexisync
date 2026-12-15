import { describe, expect, it } from 'vitest';
import {
  aiSuggestion,
  buildSingleKeyPrompt,
  parseSingleTranslation,
  pluralCategory,
  withAiSuggestion,
  withAiSuggestions,
} from './ai-assist';
import { numberSuggestions } from './assist';
import { suggestionLabel } from './i18n/format';
import { makeT } from './test/i18n';

const nl = makeT('nl');
const en = makeT('en');

describe('pluralCategory', () => {
  it('reads i18next suffixes', () => {
    expect(pluralCategory('items_one')).toBe('one');
    expect(pluralCategory('place_ordinal_few')).toBe('few');
    expect(pluralCategory('title')).toBeNull();
  });
});

describe('buildSingleKeyPrompt', () => {
  it('includes all context', () => {
    const p = buildSingleKeyPrompt({
      sourceLang: 'en',
      targetLang: 'nl',
      source: 'You have {{count}} files {{count}}',
      identifier: 'files_other',
      namespace: 'app',
      description: 'Shown in the header',
      maxLength: 30,
      neighbors: [{ identifier: 'files_one', source: 'You have one file' }],
    });
    expect(p).toContain('Target language (BCP-47): nl');
    expect(p).toContain('Namespace: app');
    expect(p).toContain('Description (context from the developer): Shown in the header');
    expect(p).toContain('Maximum length: 30 characters');
    expect(p).toContain('Plural category: other');
    expect(p).toContain('Placeholders that must appear unchanged: {{count}}\n');
    expect(p).toContain('- files_one: "You have one file"');
    expect(p).toContain('Source text: "You have {{count}} files {{count}}"');
  });
  it('omits empty context', () => {
    const p = buildSingleKeyPrompt({
      sourceLang: 'en',
      targetLang: 'de',
      source: 'Hi',
      identifier: 'hi',
      neighbors: [],
    });
    expect(p).not.toMatch(/Namespace|Description|Maximum|Plural|Placeholders|Neighbouring/);
  });
});

describe('parseSingleTranslation', () => {
  it('parses, also inside fences', () => {
    expect(parseSingleTranslation('{"translation":"Hallo"}')).toBe('Hallo');
    expect(parseSingleTranslation('```json\n{"translation":"Hoi"}\n```')).toBe('Hoi');
  });
  it('rejects unusable output', () => {
    expect(parseSingleTranslation('nope')).toBeNull();
    expect(parseSingleTranslation('{bad json}')).toBeNull();
    expect(parseSingleTranslation('{"translation":""}')).toBeNull();
    expect(parseSingleTranslation('{"other":"x"}')).toBeNull();
  });
});

describe('aiSuggestion', () => {
  it('flags a dropped placeholder as an error', () => {
    const s = aiSuggestion({ text: 'Hallo', source: 'Hello {{name}}', model: 'm' });
    expect(suggestionLabel(nl, s)).toBe('AI (met fout)');
    expect(suggestionLabel(en, s)).toBe('AI (with error)');
    expect(s.findings?.[0]).toMatchObject({ severity: 'error' });
    expect(s.pick).toEqual({ kind: 'ai', model: 'm' });
  });
  it('clean output has no findings', () => {
    const s = aiSuggestion({ text: 'Hallo {{name}}', source: 'Hello {{name}}', model: 'm' });
    expect(suggestionLabel(nl, s)).toBe('AI');
    expect(suggestionLabel(en, s)).toBe('AI');
    expect(s.findings).toBeUndefined();
  });
  it('warnings only keep the plain label', () => {
    const s = aiSuggestion({ text: 'Veel te lang', source: 'Short', model: 'm', maxLength: 3 });
    expect(suggestionLabel(nl, s)).toBe('AI');
    expect(suggestionLabel(en, s)).toBe('AI');
    expect(s.findings?.every((f) => f.severity === 'warning')).toBe(true);
  });
  it('labels the suggestion with the provider name', () => {
    const broken = aiSuggestion({
      text: 'Hallo',
      source: 'Hello {{name}}',
      model: 'deepl',
      provider: 'deepl',
    });
    expect(suggestionLabel(nl, broken)).toBe('DeepL (met fout)');
    expect(suggestionLabel(en, broken)).toBe('DeepL (with error)');
    const clean = aiSuggestion({
      text: 'Hallo {{name}}',
      source: 'Hello {{name}}',
      model: 'google-translate-v2',
      provider: 'google',
    });
    expect(suggestionLabel(nl, clean)).toBe('Google Translate');
    expect(suggestionLabel(en, clean)).toBe('Google Translate');
    const openai = aiSuggestion({
      text: 'Hallo {{name}}',
      source: 'Hello {{name}}',
      model: 'm',
      provider: 'ai-gateway',
    });
    expect(suggestionLabel(en, openai)).toBe('OpenAI');
    expect(openai.pick).toEqual({ kind: 'ai', model: 'm', provider: 'ai-gateway' });
  });
});

describe('withAiSuggestion', () => {
  const base = numberSuggestions([
    { kind: 'glossary', text: 'g', score: 0, pick: { kind: 'glossary', termId: 'g' } },
    {
      kind: 'tm',
      text: 't',
      score: 100,
      pick: { kind: 'tm', entryId: 'e', match: 'exact', score: 100 },
    },
  ]);
  it('inserts AI after TM and renumbers; replaces an earlier AI', () => {
    const ai = aiSuggestion({ text: 'a', source: 'a', model: 'm' });
    const once = withAiSuggestion(base, ai);
    expect(once.map((s) => [s.n, s.kind])).toEqual([
      [1, 'tm'],
      [2, 'ai'],
      [3, 'glossary'],
    ]);
    const twice = withAiSuggestion(once, { ...ai, text: 'b' });
    expect(twice.filter((s) => s.kind === 'ai').map((s) => s.text)).toEqual(['b']);
  });
  it('no AI keeps the list', () => {
    expect(withAiSuggestion(base, null)).toBe(base);
    expect(withAiSuggestions(base, [])).toBe(base);
    expect(withAiSuggestions(base, null)).toBe(base);
  });
  it('keeps one suggestion per provider', () => {
    const deepl = aiSuggestion({ text: 'a', source: 'a', model: 'deepl', provider: 'deepl' });
    const google = aiSuggestion({ text: 'a', source: 'a', model: 'g', provider: 'google' });
    const out = withAiSuggestions(base, [deepl, google]);
    expect(out.filter((s) => s.kind === 'ai').map((s) => s.pick)).toEqual([
      { kind: 'ai', model: 'deepl', provider: 'deepl' },
      { kind: 'ai', model: 'g', provider: 'google' },
    ]);
  });
});
