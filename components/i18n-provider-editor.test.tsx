// @vitest-environment jsdom
/**
 * ED-28: with a project (LexiSync backend wired up) the bundled `editor`
 * namespace is still served from the app, never from the CDN backend, and the
 * other namespaces keep loading through the backend.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => [] as string[]);
vi.mock('lexisync', () => ({
  default: class FakeBackend {
    static type = 'backend';
    type = 'backend' as const;
    init() {}
    read(lng: string, ns: string, cb: (err: unknown, data?: object) => void) {
      reads.push(`${lng}/${ns}`);
      cb(null, { greeting: `cdn-${lng}` });
    }
  },
}));

import { I18nInit, LanguageSwitcher } from './i18n-provider';
import { useEditorT } from './editor/use-editor-t';
import { en } from '@/lib/editor-v2/i18n/en';
import { nl } from '@/lib/editor-v2/i18n/nl';

function Probe() {
  const t = useEditorT();
  const { t: dash } = useTranslation('dashboard');
  return (
    <p>
      <span data-testid="editor">{t('saveIdle')}</span>
      <span data-testid="dash">{dash('greeting', { defaultValue: 'fallback' })}</span>
    </p>
  );
}

beforeEach(() => {
  reads.length = 0;
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ languages: [] }), { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('I18nInit with the LexiSync backend (ED-28)', () => {
  it('serves the editor namespace from the bundle and the rest from the backend', async () => {
    window.localStorage.setItem('lexisync.lng', 'nl');
    render(
      <I18nInit projectId="proj">
        <LanguageSwitcher />
        <Probe />
      </I18nInit>,
    );
    await waitFor(() => expect(screen.getByTestId('dash').textContent).toBe('cdn-nl'));
    expect(screen.getByTestId('editor').textContent).toBe(nl.saveIdle);
    expect(reads.some((r) => r.endsWith('/editor'))).toBe(false);
    expect(reads).toContain('nl/dashboard');
    // Client-side switch to English: the editor copy changes with it.
    const select = document.querySelector('label select') as HTMLSelectElement;
    select.value = 'en';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => expect(screen.getByTestId('editor').textContent).toBe(en.saveIdle));
    await waitFor(() => expect(screen.getByTestId('dash').textContent).toBe('cdn-en'));
    expect(reads.some((r) => r.endsWith('/editor'))).toBe(false);
  });
});
