// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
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

import { cmType, polyfillLayout } from './cm-test-helpers';
import { EditorShell } from './editor-shell';

polyfillLayout();

const BASE_CATALOG = {
  project: { id: 'p1', name: 'My App', referenceLng: 'en' },
  languages: [
    { code: 'en', name: 'English', isSource: true },
    { code: 'nl', name: 'Nederlands', isSource: false },
  ],
  namespaces: [
    {
      name: 'common',
      keys: [
        {
          id: 'k1',
          identifier: 'hello',
          translations: { en: 'Hello', nl: 'Hallo (pin)' },
          meta: {
            en: { origin: 'pin', reviewStatus: 'approved', contentStatus: 'active' },
            nl: { origin: 'pin', reviewStatus: 'approved', contentStatus: 'active' },
          },
        },
      ],
    },
  ],
  namespaceSummary: [{ name: 'common', keyCount: 1 }],
  page: { limit: 100, nextCursor: null, total: 1 },
};

let calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  calls = [];
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EditorShell ?release= hotfix & open-release modes (UX-04)', () => {
  it('loads frozen release pins, saves edits via pins API (not working copy), republishes, and exits', async () => {
    window.history.replaceState(null, '', '/projects/p1/translations?release=1.0');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url.includes('/releases/1.0/pins') && init?.method === 'PUT') {
          return new Response(
            JSON.stringify({ pin: { keyId: 'k1', languageCode: 'nl', value: 'Hallo hotfix' } }),
            { status: 200 },
          );
        }
        if (url === '/api/publish' && init?.method === 'POST') {
          return new Response(JSON.stringify({ ok: true, version: '1.0' }), { status: 200 });
        }
        if (url.includes('release=1.0')) {
          return new Response(
            JSON.stringify({
              ...BASE_CATALOG,
              release: { id: 'r1', name: '1.0', status: 'frozen' },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify(BASE_CATALOG), { status: 200 });
      }),
    );

    render(<EditorShell projectId="p1" userId="u1" />);
    const banner = await screen.findByTestId('release-hotfix-banner');
    expect(banner.textContent).toContain('Hotfix-modus — bevroren release 1.0');

    // Edit the Dutch cell in the standard CodeMirror editor and save on blur
    const nlRow = (await screen.findAllByTestId('lang-row')).find(
      (c) => c.getAttribute('data-lang') === 'nl',
    )!;
    fireEvent.doubleClick(nlRow);
    const view = await cmType('Hallo hotfix');
    await act(async () => {
      fireEvent.blur(view.contentDOM);
    });

    await waitFor(() => {
      const pinPut = calls.find(
        (c) => c.url.includes('/releases/1.0/pins') && c.init?.method === 'PUT',
      );
      expect(pinPut).toBeTruthy();
      expect(JSON.parse(String(pinPut!.init!.body))).toEqual({
        keyId: 'k1',
        languageCode: 'nl',
        value: 'Hallo hotfix',
      });
    });
    // Working-copy PATCH /api/catalog must NOT be called
    expect(calls.some((c) => c.url.startsWith('/api/catalog') && c.init?.method === 'PATCH')).toBe(
      false,
    );

    // Republish 1.0
    fireEvent.click(screen.getByTestId('release-hotfix-republish'));
    const fb = await screen.findByTestId('release-hotfix-feedback');
    expect(fb.textContent).toContain('1.0 opnieuw gepubliceerd naar CDN.');

    // Exit back to working copy
    fireEvent.click(screen.getByTestId('release-banner-exit'));
    await waitFor(() => {
      expect(screen.queryByTestId('release-hotfix-banner')).toBeNull();
      expect(window.location.search).toBe('');
    });
  });

  it('shows open release banner and clears back to working copy', async () => {
    window.history.replaceState(null, '', '/projects/p1/translations?release=2.0');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('release=2.0')) {
          return new Response(
            JSON.stringify({
              ...BASE_CATALOG,
              release: { id: 'r2', name: '2.0', status: 'open' },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify(BASE_CATALOG), { status: 200 });
      }),
    );

    render(<EditorShell projectId="p1" userId="u1" />);
    const banner = await screen.findByTestId('release-open-banner');
    expect(banner.textContent).toContain('Open release 2.0');

    fireEvent.click(screen.getByTestId('release-banner-exit'));
    await waitFor(() => {
      expect(screen.queryByTestId('release-open-banner')).toBeNull();
    });
  });

  it('shows missing release banner when release is not found', async () => {
    window.history.replaceState(null, '', '/projects/p1/translations?release=missing');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('release=missing')) {
          return new Response(JSON.stringify({ error: 'Release not found' }), { status: 404 });
        }
        return new Response(JSON.stringify(BASE_CATALOG), { status: 200 });
      }),
    );

    render(<EditorShell projectId="p1" userId="u1" />);
    const banner = await screen.findByTestId('release-missing-banner');
    expect(banner.textContent).toContain('Release "missing" is niet gevonden.');
  });
});
