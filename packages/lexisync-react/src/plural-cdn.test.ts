/**
 * ED-14: a plural group on the CDN is plain i18next suffix keys. The
 * published golden slices (real publish output, lib/__fixtures__) load into
 * createLexiSyncI18n without any plural config, and t() with a count picks
 * the CLDR form. A missing CLDR form uses that language's `_other` key when it
 * exists (i18next 27) before the fallback language. A form with no `_other`
 * either (or a draft, ED-P1) still falls back.
 */
import { describe, expect, it, vi } from 'vitest';
import golden from '../../../lib/__fixtures__/cdn-golden.json';
import { createLexiSyncI18n } from './createI18n';

const published = golden.published as Record<string, string>;
const SLICES: Record<string, Record<string, string>> = {
  en: JSON.parse(published['cdn/p1/production/en/common.json']),
  nl: JSON.parse(published['cdn/p1/production/nl/common.json']),
  // Polish needs one/few/many/other. "many" is missing (e.g. still a draft).
  // i18next 27 then uses `_other` in Polish before falling back to English.
  pl: {
    'cart.items_one': '{{count}} produkt',
    'cart.items_few': '{{count}} produkty',
    'cart.items_other': '{{count}} produktu',
  },
  // ED-15: gender variants are plain context keys (also with plural suffixes).
  de: {
    friend: 'Eine Person',
    friend_male: 'Ein Freund',
    friend_female: 'Eine Freundin',
    friends_male_one: '{{count}} Freund',
    friends_male_other: '{{count}} Freunde',
  },
};

vi.mock('lexisync', () => {
  class Backend {
    static type = 'backend';
    type = 'backend';
    init() {}
    read(lng: string, _ns: string, cb: (e: Error | null, d: Record<string, string>) => void) {
      cb(null, SLICES[lng] ?? {});
    }
  }
  return { default: Backend, __esModule: true };
});

async function t(lng: string) {
  const i18n = await createLexiSyncI18n({
    projectId: 'p1',
    apiUrl: 'https://lexisync.example.com',
    lng,
    version: 'production',
  });
  return (count: number) => i18n.t('cart.items', { count });
}

describe('plural CDN output with lexisync-react (i18next JSON v4)', () => {
  it('golden suffix keys are plain keys in the slice', () => {
    expect(Object.keys(SLICES.nl).filter((k) => k.startsWith('cart.items'))).toEqual([
      'cart.items_one',
      'cart.items_other',
    ]);
  });

  it('t() with count picks the CLDR form, no config change', async () => {
    const nl = await t('nl');
    const en = await t('en');
    const pl = await t('pl');
    expect({
      nl: [0, 1, 2, 5, 21].map(nl),
      en: [0, 1, 2, 5, 21].map(en),
      pl: [1, 2, 5, 22].map(pl),
    }).toMatchInlineSnapshot(`
      {
        "en": [
          "0 items",
          "1 item",
          "2 items",
          "5 items",
          "21 items",
        ],
        "nl": [
          "0 artikelen",
          "1 artikel",
          "2 artikelen",
          "5 artikelen",
          "21 artikelen",
        ],
        "pl": [
          "1 produkt",
          "2 produkty",
          "5 produktu",
          "22 produkty",
        ],
      }
    `);
  });
});

describe('context variant CDN output (ED-15)', () => {
  it('t() with context (and count) resolves the plain context keys', async () => {
    const i18n = await createLexiSyncI18n({
      projectId: 'p1',
      apiUrl: 'https://lexisync.example.com',
      lng: 'de',
      version: 'production',
    });
    expect([
      i18n.t('friend'),
      i18n.t('friend', { context: 'male' }),
      i18n.t('friend', { context: 'female' }),
      i18n.t('friend', { context: 'other' }),
      i18n.t('friends', { context: 'male', count: 1 }),
      i18n.t('friends', { context: 'male', count: 3 }),
    ]).toEqual([
      'Eine Person',
      'Ein Freund',
      'Eine Freundin',
      'Eine Person',
      '1 Freund',
      '3 Freunde',
    ]);
  });
});
