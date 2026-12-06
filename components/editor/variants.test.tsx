// @vitest-environment jsdom
/** ED-15: gender variants as tabs in one key block; ICU highlighting and checks. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/catalog-editor', () => ({ CatalogEditor: () => null }));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { usePaletteActions } from '@/components/palette-registry';
import { cmKey, cmType, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl', 'pl'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        { id: 'k1', identifier: 'friend', translations: { en: 'A friend', nl: 'Een vriend(in)' } },
        {
          id: 'k2',
          identifier: 'friend_male',
          translations: { en: 'A boyfriend', nl: 'Een vriend' },
        },
        { id: 'k3', identifier: 'friend_female', translations: { en: 'A girlfriend' } },
        { id: 'k4', identifier: 'items_male_one', translations: { en: '{{count}} item' } },
        {
          id: 'k5',
          identifier: 'items_male_other',
          translations: { en: '{{count}} items', nl: '{{count}} dingen' },
        },
        {
          id: 'k6',
          identifier: 'count',
          translations: {
            en: '{n, plural, one {# file} other {# files}}',
            pl: '{n, plural, one {# plik} other {# pliki}}',
            nl: '{n, plural, one {# bestand} other {# bestanden}',
          },
        },
        { id: 'k7', identifier: 'title', translations: { en: 'Title', nl: 'Titel' } },
        { id: 'k8', identifier: 'n_one', translations: { en: 'one' } },
        { id: 'k9', identifier: 'n_other', translations: { en: 'many', nl: 'veel' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 9 }],
  page: { limit: 100, nextCursor: null, total: 9 },
};

let patches: any[] = [];
let bulk: any[] = [];
let catalogGets = 0;
let patchStatus = 200;
beforeEach(() => {
  patches = [];
  bulk = [];
  catalogGets = 0;
  patchStatus = 200;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        patches.push(body);
        if (patchStatus !== 200) return new Response('{}', { status: patchStatus });
        return new Response(
          JSON.stringify({
            keyId: `new-${body.identifier}`,
            currentRevisionId: 'r1',
            changed: true,
          }),
        );
      }
      if (u.includes('/bulk')) {
        bulk.push(JSON.parse(String(init!.body)));
        return new Response(JSON.stringify({ done: 3, skipped: 0, pairs: [] }));
      }
      if (u.includes('/assist?')) return new Response(JSON.stringify({ suggestions: [] }));
      if (u.startsWith('/api/catalog/status')) return new Response('{}');
      if (u.startsWith('/api/intelligence')) return new Response('{}');
      catalogGets++;
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Palette() {
  const actions = usePaletteActions();
  return (
    <div>
      {actions.map((a) => (
        <button key={a.id} type="button" data-testid={a.id} onClick={a.run}>
          {a.label}
        </button>
      ))}
    </div>
  );
}

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
const at = (el: HTMLElement) => act(() => el.focus());
const tabs = (el: HTMLElement) =>
  within(el)
    .getAllByRole('tab')
    .map((t) => t.getAttribute('data-category'));
const F = 'vr:a:friend';
const I = 'vr:a:items';
const variantOf = (el: HTMLElement) =>
  within(within(el).getByTestId('variant-tabs'))
    .getByRole('tab', { selected: true })
    .getAttribute('data-variant');
const value = (el: HTMLElement) => within(el).getByTestId('row-value').textContent;
const announced = () => screen.getByTestId('grid-announcer').textContent;
const status = () => screen.getByTestId('editor-statusbar').textContent;

async function mount() {
  render(
    <>
      <Palette />
      <EditorShell projectId="p1" userId="u1" />
    </>,
  );
  await screen.findByTestId('language-grid');
}

describe('ED-15 context variants', () => {
  it('base + _male/_female form one block with variant tabs per language row', async () => {
    await mount();
    const blocks = screen.getAllByTestId('key-block');
    expect(blocks.map((b) => b.getAttribute('data-key-id'))).toEqual([F, I, 'k6', 'k7', 'pl:a:n']);
    expect(within(blocks[0]).getByTestId('key-identifier').textContent).toBe('friend');
    expect(within(blocks[0]).getByTestId('variant-badge').textContent).toBe('varianten');
    expect(within(blocks[0]).queryByTestId('plural-badge')).toBeNull();
    expect(within(blocks[1]).getByTestId('plural-badge').textContent).toBe('meervoud');
    expect(within(blocks[3]).queryByTestId('variant-badge')).toBeNull();
    const nl = row(F, 'nl');
    expect(
      within(within(nl).getByTestId('variant-tabs'))
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['basis', 'mannelijk', 'vrouwelijk']);
    expect(variantOf(nl)).toBe('');
    expect(value(nl)).toBe('Een vriend(in)');
    at(nl);
    fireEvent.click(within(nl).getByText('mannelijk'));
    expect(variantOf(row(F, 'nl'))).toBe('male');
    expect(value(row(F, 'nl'))).toBe('Een vriend');
    expect(announced()).toBe('nl: variant mannelijk');
    // Other language rows keep their own variant.
    expect(value(row(F, 'en'))).toBe('A friend');
  });

  it('saving an empty variant writes that context key; approve compares with its source', async () => {
    await mount();
    at(row(F, 'nl'));
    fireEvent.click(within(row(F, 'nl')).getByText('vrouwelijk'));
    expect(within(row(F, 'nl')).getByTestId('row-placeholder')).toBeTruthy();
    fireEvent.doubleClick(row(F, 'nl'));
    await cmType('Een vriendin');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({
      namespace: 'a',
      identifier: 'friend_female',
      languageCode: 'nl',
      value: 'Een vriendin',
    });
  });

  it('Alt+Right/Left walks the variant tabs, and variant × plural tabs', async () => {
    await mount();
    const r = () => row(F, 'nl');
    at(r());
    fireEvent.keyDown(r(), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(variantOf(r())).toBe('male'));
    fireEvent.keyDown(r(), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(variantOf(r())).toBe('female'));
    fireEvent.keyDown(r(), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(variantOf(r())).toBe(''));
    fireEvent.keyDown(r(), { key: 'ArrowLeft', altKey: true });
    await waitFor(() => expect(variantOf(r())).toBe('female'));
    // items has one variant (male) with plural forms one/other.
    const i = () => row(I, 'nl');
    at(i());
    expect(within(i()).getByTestId('row-placeholder')).toBeTruthy();
    fireEvent.keyDown(i(), { key: 'ArrowLeft', altKey: true });
    await waitFor(() =>
      expect(
        within(within(i()).getByTestId('plural-tabs'))
          .getByRole('tab', { selected: true })
          .getAttribute('data-category'),
      ).toBe('other'),
    );
    expect(value(i())).toBe('{{count}} dingen');
    expect(announced()).toBe('nl: vorm other');
  });

  it('Gendervarianten maken: _male/_female per form with the source value, never overwriting', async () => {
    await mount();
    at(row(F, 'en'));
    fireEvent.click(screen.getByTestId('editor-v2:variant.make'));
    await waitFor(() => expect(status()).toContain('Kies eerst een key zonder varianten.'));
    at(row('k7', 'nl'));
    let before = catalogGets;
    fireEvent.click(screen.getByTestId('editor-v2:variant.make'));
    await waitFor(() => expect(catalogGets).toBe(before + 1));
    expect(patches.map((p) => [p.identifier, p.languageCode, p.value, p.baseRevisionId])).toEqual([
      ['title_male', 'en', 'Title', null],
      ['title_female', 'en', 'Title', null],
    ]);
    expect(status()).toContain('Varianten gemaakt: title_male / title_female.');
    patches = [];
    at(row('pl:a:n', 'nl'));
    before = catalogGets;
    fireEvent.click(screen.getByTestId('editor-v2:variant.make'));
    await waitFor(() => expect(catalogGets).toBe(before + 1));
    expect(patches.map((p) => p.identifier)).toEqual([
      'n_male_one',
      'n_male_other',
      'n_female_one',
      'n_female_other',
    ]);
    patchStatus = 409;
    fireEvent.click(screen.getByTestId('editor-v2:variant.make'));
    await waitFor(() => expect(status()).toContain('Een variant van n bestaat al'));
    patchStatus = 500;
    fireEvent.click(screen.getByTestId('editor-v2:variant.make'));
    await waitFor(() => expect(status()).toContain('Varianten maken mislukt.'));
    // Maak meervoud refuses a variant row.
    at(row(F, 'en'));
    fireEvent.click(screen.getByTestId('editor-v2:plural.make'));
    await waitFor(() => expect(status()).toContain('Kies eerst een gewone key'));
  });
});

describe('ED-15 ICU messages', () => {
  it('ICU structure is highlighted; text keeps placeholder chips', async () => {
    await mount();
    const en = row('k6', 'en');
    expect(
      within(en)
        .getAllByTestId('icu-token')
        .map((t) => t.textContent),
    ).toEqual(['{n, plural, one {#', '} other {#', '}}']);
    expect(value(en)).toBe('{n, plural, one {# file} other {# files}}');
    expect(within(row('k7', 'en')).queryByTestId('icu-token')).toBeNull();
  });

  it('missing CLDR categories warn; unbalanced braces block approving', async () => {
    await mount();
    at(row('k6', 'pl'));
    expect(within(row('k6', 'pl')).getByTestId('row-findings').textContent).toContain(
      'ICU-meervoud mist categorieën voor pl: few, many',
    );
    at(row('k6', 'nl'));
    expect(within(row('k6', 'nl')).getByTestId('row-findings').textContent).toContain(
      'Accolades of haken zijn niet in balans',
    );
  });
});
