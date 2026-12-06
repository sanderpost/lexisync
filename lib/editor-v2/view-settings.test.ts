import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW,
  computeKeyRows,
  dropLang,
  moveLang,
  parseStoredView,
  parseViewParams,
  resolveLanguages,
  resolveView,
  sourcePlusOne,
  toggleLang,
  viewStorageKey,
  writeViewParams,
} from './view-settings';

const LANGS = ['en', 'nl', 'de', 'fr'];

describe('view settings defaults and keys', () => {
  it('defaults match the spec table', () => {
    expect(DEFAULT_VIEW).toEqual({
      langs: null,
      showSource: true,
      showEmpty: false,
      density: 'compact',
      meta: true,
      clamp: true,
      chrome: true,
      group: true,
      collapse: false,
      enter: 'nextKey',
      singleKeys: true,
    });
  });

  it('storage key is per user per project', () => {
    expect(viewStorageKey('p1', 'u1')).toBe('lexisync.editorV2.view:u1:p1');
    expect(viewStorageKey('p1')).toBe('lexisync.editorV2.view:anon:p1');
  });
});

describe('URL params', () => {
  it('applies langs, showEmpty, density, meta, collapse and enter from a URL', () => {
    const p = new URLSearchParams(
      'langs=nl,de,nl&showEmpty=1&density=comfortable&meta=0&collapse=true&enter=nextRow&src=off&keys=0&clamp=false&chrome=on&group=0',
    );
    expect(parseViewParams(p)).toEqual({
      langs: ['nl', 'de'],
      showEmpty: true,
      density: 'comfortable',
      meta: false,
      collapse: true,
      enter: 'nextRow',
      showSource: false,
      singleKeys: false,
      clamp: false,
      chrome: true,
      group: false,
    });
  });

  it('ignores unknown values', () => {
    expect(parseViewParams(new URLSearchParams('density=huge&enter=x&meta=maybe'))).toEqual({});
    expect(parseViewParams(new URLSearchParams('langs='))).toEqual({ langs: [] });
  });

  it('writes non-default fields and preserves unrelated params', () => {
    const view = { ...DEFAULT_VIEW, langs: ['nl'], density: 'comfortable' as const, meta: false };
    const out = writeViewParams(new URLSearchParams('view=x&collapse=1'), view);
    expect(out.toString()).toBe('view=x&langs=nl&density=comfortable&meta=0');
    const all = writeViewParams(new URLSearchParams(), {
      ...DEFAULT_VIEW,
      enter: 'nextRow',
      showEmpty: true,
    });
    expect(all.toString()).toBe('enter=nextRow&showEmpty=1');
    expect(writeViewParams(new URLSearchParams('langs=nl'), DEFAULT_VIEW).toString()).toBe('');
  });

  it('round-trips through the URL', () => {
    const view = {
      ...DEFAULT_VIEW,
      langs: ['de', 'nl'],
      showEmpty: true,
      collapse: true,
      enter: 'nextRow' as const,
    };
    expect(resolveView({}, parseViewParams(writeViewParams(new URLSearchParams(), view)))).toEqual(
      view,
    );
  });
});

describe('stored view', () => {
  it('parses stored JSON tolerantly', () => {
    expect(parseStoredView(null)).toEqual({});
    expect(parseStoredView('{bad')).toEqual({});
    expect(parseStoredView('[]')).toEqual({});
    expect(parseStoredView('7')).toEqual({});
    expect(
      parseStoredView(
        JSON.stringify({
          langs: ['nl', 'nl', 'de'],
          density: 'comfortable',
          enter: 'nextRow',
          meta: false,
          collapse: 'yes',
        }),
      ),
    ).toEqual({ langs: ['nl', 'de'], density: 'comfortable', enter: 'nextRow', meta: false });
    expect(parseStoredView(JSON.stringify({ langs: null }))).toEqual({ langs: null });
    expect(parseStoredView(JSON.stringify({ langs: [1], density: 'x', enter: 'y' }))).toEqual({});
  });

  it('URL wins over storage, storage over defaults', () => {
    expect(resolveView({ density: 'comfortable', meta: false }, { meta: true }).density).toBe(
      'comfortable',
    );
    expect(resolveView({ meta: false }, { meta: true }).meta).toBe(true);
    expect(resolveView({}, {})).toEqual(DEFAULT_VIEW);
  });
});

describe('resolveLanguages', () => {
  it('all targets by default, source never a target', () => {
    expect(resolveLanguages(DEFAULT_VIEW, 'en', LANGS)).toEqual({
      visible: ['nl', 'de', 'fr'],
      hidden: [],
    });
  });

  it('keeps view order, drops unknown codes and the source', () => {
    expect(
      resolveLanguages({ ...DEFAULT_VIEW, langs: ['de', 'en', 'xx', 'nl'] }, 'en', LANGS),
    ).toEqual({ visible: ['de', 'nl'], hidden: ['fr'] });
  });
});

describe('computeKeyRows', () => {
  const base = { showSource: true, showEmpty: false, collapse: false };
  const tr = { en: 'Hi', nl: 'Hoi', de: '', fr: undefined };

  it('source row is always first, regardless of reorder attempts', () => {
    const { visible, hidden } = resolveLanguages(
      { ...DEFAULT_VIEW, langs: ['de', 'nl', 'en'] },
      'en',
      LANGS,
    );
    const rows = computeKeyRows({
      source: 'en',
      visible,
      hidden,
      view: base,
      translations: tr,
      focused: false,
    });
    expect(rows.map((r) => r.lang)).toEqual(['en', 'de', 'nl']);
    expect(rows[0].kind).toBe('source');
    expect(moveLang(['de', 'nl'], 'de', -1)).toEqual(['de', 'nl']);
  });

  it('ED-16: revealed languages show for this key only, also when collapsed', () => {
    const opts = {
      source: 'en',
      visible: ['nl'],
      hidden: ['de', 'fr'],
      translations: tr,
      revealed: ['fr', 'nl', 'en', 'de'],
    };
    const rows = computeKeyRows({ ...opts, view: base, focused: false });
    expect(rows.map((r) => [r.lang, r.kind])).toEqual([
      ['en', 'source'],
      ['nl', 'target'],
      ['fr', 'outside'],
      ['de', 'outside'],
    ]);
    const shown = computeKeyRows({
      ...opts,
      view: { ...base, showEmpty: true, collapse: true },
      focused: false,
      activeLang: 'nl',
      revealed: ['fr'],
    });
    expect(shown.map((r) => r.lang)).toEqual(['en', 'nl', 'fr']);
  });

  it('hiding de removes de rows; showEmpty brings back an empty de as outside', () => {
    const visible = ['nl'];
    const hidden = ['de', 'fr'];
    expect(
      computeKeyRows({
        source: 'en',
        visible,
        hidden,
        view: base,
        translations: tr,
        focused: false,
      }).map((r) => r.lang),
    ).toEqual(['en', 'nl']);
    const withEmpty = computeKeyRows({
      source: 'en',
      visible,
      hidden,
      view: { ...base, showEmpty: true },
      translations: { ...tr, fr: 'Salut' },
      focused: false,
    });
    expect(withEmpty).toEqual([
      { lang: 'en', kind: 'source' },
      { lang: 'nl', kind: 'target' },
      { lang: 'de', kind: 'outside' },
    ]);
  });

  it('collapse: unfocused keys show source + active language; focused key shows all', () => {
    const args = {
      source: 'en',
      visible: ['nl', 'de'],
      hidden: ['fr'],
      view: { ...base, collapse: true, showEmpty: true },
      translations: tr,
    };
    expect(
      computeKeyRows({ ...args, focused: false, activeLang: 'de' }).map((r) => r.lang),
    ).toEqual(['en', 'de']);
    expect(computeKeyRows({ ...args, focused: false }).map((r) => r.lang)).toEqual(['en', 'nl']);
    expect(
      computeKeyRows({ ...args, focused: false, activeLang: 'en' }).map((r) => r.lang),
    ).toEqual(['en']);
    expect(computeKeyRows({ ...args, focused: true, activeLang: 'de' }).map((r) => r.lang)).toEqual(
      ['en', 'nl', 'de', 'fr'],
    );
    // collapse off: all visible languages on every key
    expect(
      computeKeyRows({ ...args, view: base, focused: false, activeLang: 'de' }).map((r) => r.lang),
    ).toEqual(['en', 'nl', 'de']);
  });

  it('without source row and targets falls back to the source', () => {
    expect(
      computeKeyRows({
        source: 'en',
        visible: [],
        hidden: [],
        view: { ...base, showSource: false },
        translations: {},
        focused: false,
      }),
    ).toEqual([{ lang: 'en', kind: 'source' }]);
    expect(
      computeKeyRows({
        source: 'en',
        visible: ['nl'],
        hidden: [],
        view: { ...base, showSource: false },
        translations: {},
        focused: false,
      }),
    ).toEqual([{ lang: 'nl', kind: 'target' }]);
  });
});

describe('preset and reorder helpers', () => {
  it('Source + nl leaves a two-row key block and a shareable URL', () => {
    const view = sourcePlusOne({ ...DEFAULT_VIEW, showSource: false, collapse: true }, 'nl');
    const { visible, hidden } = resolveLanguages(view, 'en', LANGS);
    const rows = computeKeyRows({
      source: 'en',
      visible,
      hidden,
      view,
      translations: {},
      focused: false,
    });
    expect(rows.map((r) => r.lang)).toEqual(['en', 'nl']);
    expect(writeViewParams(new URLSearchParams(), view).get('langs')).toBe('nl');
  });

  it('moveLang / dropLang / toggleLang', () => {
    expect(moveLang(['nl', 'de', 'fr'], 'de', -1)).toEqual(['de', 'nl', 'fr']);
    expect(moveLang(['nl', 'de', 'fr'], 'de', 1)).toEqual(['nl', 'fr', 'de']);
    expect(moveLang(['nl', 'de'], 'de', 1)).toEqual(['nl', 'de']);
    expect(moveLang(['nl'], 'xx', 1)).toEqual(['nl']);
    expect(dropLang(['nl', 'de', 'fr'], 'fr', 'nl')).toEqual(['fr', 'nl', 'de']);
    expect(dropLang(['nl', 'de', 'fr'], 'nl', null)).toEqual(['de', 'fr', 'nl']);
    expect(dropLang(['nl', 'de'], 'nl', 'nl')).toEqual(['nl', 'de']);
    expect(dropLang(['nl', 'de'], 'xx', 'nl')).toEqual(['nl', 'de']);
    expect(dropLang(['nl', 'de'], 'nl', 'zz')).toEqual(['nl', 'de']);
    expect(toggleLang(['nl', 'de'], 'nl')).toEqual(['de']);
    expect(toggleLang(['de'], 'nl')).toEqual(['de', 'nl']);
  });
});
