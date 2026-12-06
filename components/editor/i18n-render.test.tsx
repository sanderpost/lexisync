// @vitest-environment jsdom
/**
 * ED-28: the editor follows the app's language switcher. Renders the real
 * <I18nInit> (the app's provider) around the editor, in EN and NL, and switches
 * the language client-side without a reload.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/lib/editor-v2/i18n/en';
import { nl } from '@/lib/editor-v2/i18n/nl';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/catalog-editor', () => ({
  CatalogEditor: () => <div data-testid="legacy-catalog-editor" />,
}));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { I18nInit, LanguageSwitcher } from '@/components/i18n-provider';
import { polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';
import { ShortcutHelp } from './shortcut-help';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'My App', referenceLng: 'en' },
  languages: [
    { code: 'en', name: 'English', isSource: true },
    { code: 'nl', name: 'Nederlands', isSource: false },
  ],
  namespaces: [
    {
      name: 'common',
      keys: [{ id: 'k1', identifier: 'hello', translations: { en: 'Hello', nl: 'Hallo' } }],
    },
  ],
  namespaceSummary: [{ name: 'common', keyCount: 1 }],
  page: { limit: 100, nextCursor: null, total: 1 },
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/projects/p1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(CATALOG), { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = async (lng: 'en' | 'nl') => {
  window.localStorage.setItem('lexisync.lng', lng);
  const utils = render(
    <I18nInit>
      <LanguageSwitcher />
      <EditorShell projectId="p1" userId="u1" />
    </I18nInit>,
  );
  await screen.findByTestId('language-grid');
  return utils;
};

const switcher = () => document.querySelector('label select') as HTMLSelectElement;

const tabs = () =>
  within(screen.getByTestId('editor-v2-panel'))
    .getAllByRole('tab')
    .map((t) => t.textContent);

/** Strings that exist only in Dutch (differ from EN and are not part of it). */
function dutchOnly(): string[] {
  const flat = (o: object, out: string[] = []): string[] => {
    for (const v of Object.values(o)) typeof v === 'string' ? out.push(v) : flat(v, out);
    return out;
  };
  const enAll = flat(en).join('\n');
  return flat(nl).filter((s) => s.length >= 8 && !s.includes('{{') && !enAll.includes(s));
}

describe('Editor v2 follows the language switcher (ED-28)', () => {
  it('renders in English when the app language is English', async () => {
    await mount('en');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByTestId('save-state').textContent).toBe('All saved');
    expect(tabs()).toEqual(['Context', 'Assist', 'History', 'Comments']);
    expect(screen.getByTestId('toggle-sidebar').getAttribute('aria-label')).toBe(en.toggleSidebar);
  });

  it('renders in Dutch when the app language is Dutch', async () => {
    await mount('nl');
    expect(screen.getByTestId('save-state').textContent).toBe('Alles opgeslagen');
    expect(tabs()).toEqual(['Context', 'Assist', 'Historie', 'Reacties']);
    expect(screen.getByTestId('toggle-sidebar').getAttribute('aria-label')).toBe(nl.toggleSidebar);
  });

  it('switches client-side, without a reload, in both directions', async () => {
    const before = window.location.href;
    (window as unknown as { marker?: number }).marker = 42; // a reload would drop this
    await mount('en');
    const select = switcher();
    expect(select.value).toBe('en');
    fireEvent.change(select, { target: { value: 'nl' } });
    expect(await screen.findByText('Alles opgeslagen')).toBeTruthy();
    await screen.findByTestId('language-grid');
    expect(tabs()).toEqual(['Context', 'Assist', 'Historie', 'Reacties']);
    expect(window.localStorage.getItem('lexisync.lng')).toBe('nl');
    expect(document.documentElement.lang).toBe('nl');
    fireEvent.change(switcher(), { target: { value: 'en' } });
    expect(await screen.findByText('All saved')).toBeTruthy();
    expect(window.location.href).toBe(before);
    expect((window as unknown as { marker?: number }).marker).toBe(42);
  });

  it('shows no Dutch-only copy in English (shell + shortcut help)', async () => {
    await mount('en');
    fireEvent.keyDown(document.body, { key: '?' });
    const text = document.body.textContent ?? '';
    const leaks = dutchOnly().filter((s) => text.includes(s));
    expect(leaks).toEqual([]);
    expect(await screen.findByTestId('shortcut-help')).toBeTruthy();
  });

  it('shortcut help follows the language (labels, groups, Space key name)', async () => {
    window.localStorage.setItem('lexisync.lng', 'en');
    const { unmount } = render(
      <I18nInit>
        <ShortcutHelp onClose={() => {}} singleKeys />
      </I18nInit>,
    );
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      en.shortcutGroups.navigation,
      en.shortcutGroups.editing,
      en.shortcutGroups.view,
      en.shortcutGroups.general,
    ]);
    expect(screen.getByText(en.shortcuts.select.toggle)).toBeTruthy();
    unmount();
    window.localStorage.setItem('lexisync.lng', 'nl');
    render(
      <I18nInit>
        <ShortcutHelp onClose={() => {}} singleKeys />
      </I18nInit>,
    );
    expect(screen.getAllByRole('heading', { level: 3 })[0].textContent).toBe(
      nl.shortcutGroups.navigation,
    );
    expect(screen.getByText(nl.shortcuts.select.toggle)).toBeTruthy();
    expect(screen.getByText(nl.shortcutKeyNames.space)).toBeTruthy();
  });

  it('other languages fall back to the English copy', async () => {
    const { default: i18next } = await import('i18next');
    const inst = i18next.createInstance();
    const { editorResources, EDITOR_NS } = await import('@/lib/editor-v2/i18n');
    await inst.init({
      lng: 'de',
      fallbackLng: 'en',
      ns: [EDITOR_NS],
      resources: editorResources,
    });
    expect(inst.t('saveIdle', { ns: EDITOR_NS })).toBe(en.saveIdle);
    await inst.changeLanguage('nl-BE');
    expect(inst.t('saveIdle', { ns: EDITOR_NS })).toBe(nl.saveIdle);
    await act(async () => {});
  });
});
