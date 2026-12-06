import { describe, expect, it } from 'vitest';
import {
  catalogPatchesAfterRestore,
  otherLanguages,
  staleSourceDiff,
  timeline,
  type Revision,
} from './history';

const rev = (id: string, revision: number, value: string, languageCode = 'nl'): Revision => ({
  id,
  revision,
  languageCode,
  value,
  origin: 'human',
  actorEmail: 'a@x.nl',
  createdAt: '2026-12-01T10:00:00.000Z',
});

describe('history timeline (ED-16)', () => {
  it('newest first, diff against the previous revision, current marked', () => {
    const t = timeline(
      [rev('r1', 1, 'Hallo wereld'), rev('r2', 2, 'Hallo daar'), rev('e1', 1, 'Hi', 'en')],
      'nl',
      'r1',
    );
    expect(t.map((e) => [e.id, e.current])).toEqual([
      ['r2', false],
      ['r1', true],
    ]);
    expect(t[0].diff).toEqual([
      { op: 'eq', text: 'Hallo ' },
      { op: 'del', text: 'wereld' },
      { op: 'add', text: 'daar' },
    ]);
    expect(t[1].diff).toEqual([{ op: 'add', text: 'Hallo wereld' }]);
  });

  it('unknown current revision: the newest is current; empty history', () => {
    expect(timeline([rev('r1', 1, 'a'), rev('r2', 2, 'b')], 'nl').map((e) => e.current)).toEqual([
      true,
      false,
    ]);
    expect(timeline([], 'nl', null)).toEqual([]);
  });
});

describe('stale source diff (ED-16)', () => {
  const src = [rev('s1', 1, 'Save the file', 'en'), rev('s2', 2, 'Save all files', 'en')];
  it('shows exactly the changed words since the base revision', () => {
    expect(staleSourceDiff(src, 's1', 'Save all files')).toEqual({
      before: 'Save the file',
      revision: 1,
      diff: [
        { op: 'eq', text: 'Save ' },
        { op: 'del', text: 'the file' },
        { op: 'add', text: 'all files' },
      ],
    });
  });
  it('unknown base → null', () => {
    expect(staleSourceDiff(src, null, 'x')).toBeNull();
    expect(staleSourceDiff(src, 'gone', 'x')).toBeNull();
  });
});

describe('other languages (ED-16)', () => {
  it('source first, active row left out, hidden flagged, n only for values', () => {
    expect(
      otherLanguages({
        languages: ['en', 'nl', 'de', 'fr', 'pl'],
        source: 'en',
        active: 'nl',
        hidden: ['fr', 'pl'],
        translations: { en: 'Hi', nl: 'Hoi', de: '', fr: 'Salut', pl: undefined },
      }),
    ).toEqual([
      { code: 'en', value: 'Hi', hidden: false, n: 1 },
      { code: 'de', value: '', hidden: false, n: null },
      { code: 'fr', value: 'Salut', hidden: true, n: 2 },
      { code: 'pl', value: '', hidden: true, n: null },
    ]);
  });
  it('numbers stop at nine', () => {
    const languages = Array.from({ length: 11 }, (_, i) => `l${i}`);
    const out = otherLanguages({
      languages,
      source: 'l0',
      active: null,
      hidden: [],
      translations: Object.fromEntries(languages.map((l) => [l, 'x'])),
    });
    expect(out.map((o) => o.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, null, null]);
  });
});

describe('catalog patches after restore (ED-26)', () => {
  it('restoring a target only updates that cell and clears stale', () => {
    expect(
      catalogPatchesAfterRestore({
        restoredLang: 'nl',
        restoredValue: 'Opslaan',
        sourceLang: 'en',
        revisionId: 'r9',
        keyLangs: ['en', 'nl', 'de'],
      }),
    ).toEqual([
      {
        lang: 'nl',
        value: 'Opslaan',
        meta: { currentRevisionId: 'r9', reviewStatus: 'unreviewed', stale: false },
      },
    ]);
  });

  it('restoring the source marks existing target langs stale without a reload', () => {
    expect(
      catalogPatchesAfterRestore({
        restoredLang: 'en',
        restoredValue: 'Save',
        sourceLang: 'en',
        revisionId: 'r3',
        keyLangs: ['en', 'nl', 'de'],
      }),
    ).toEqual([
      { lang: 'en', value: 'Save', meta: { currentRevisionId: 'r3', reviewStatus: 'unreviewed' } },
      { lang: 'nl', meta: { stale: true } },
      { lang: 'de', meta: { stale: true } },
    ]);
    expect(
      catalogPatchesAfterRestore({
        restoredLang: 'en',
        restoredValue: 'Save',
        sourceLang: 'en',
        revisionId: null,
        keyLangs: ['en'],
      }),
    ).toEqual([
      { lang: 'en', value: 'Save', meta: { currentRevisionId: null, reviewStatus: 'unreviewed' } },
    ]);
  });
});
