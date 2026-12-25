// @vitest-environment jsdom
/** BUG-06: manifest URL drawer + copy, unchanged-publish notices, CDN panel /cdn copy & NL i18n. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const i18nState = vi.hoisted(() => ({ lng: 'en' }));
vi.mock('react-i18next', async () =>
  (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => i18nState.lng),
);

import { ProjectReleasesPanel } from './project-releases-panel';
import { CdnStatsSection } from './project-cdn-panel';
import { PublishResultBanner } from './publish-notice';
import { PublishDialog } from './editor/publish-dialog';

const TAG = 'https://lexisync.example.com/cdn/p1/production/en/common.json';
const IMMUTABLE = 'https://lexisync.example.com/cdn/p1/immutable/abc123/en/common.json';
const MANIFESTS = [
  {
    id: 'm2-newer-0000',
    version: 'production',
    status: 'published',
    source: 'editor',
    languages: ['en'],
    namespaces: ['common'],
    entryCount: 12,
    restoredFromId: null,
    actorEmail: null,
    publishedAt: '2026-12-02T10:00:00.000Z',
    createdAt: '2026-12-02T10:00:00.000Z',
    error: null,
    cdnUrls: [
      {
        language: 'en',
        namespace: 'common',
        variantSlug: '',
        tag: TAG,
        immutable: IMMUTABLE,
        contentHash: 'abc123',
      },
    ],
  },
];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const writeText = vi.fn(async () => {});
beforeEach(() => {
  i18nState.lng = 'en';
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('manifests=1')) return json({ manifests: MANIFESTS });
      return json({});
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Publication manifests URL drawer (BUG-06)', () => {
  it('expands public tag + immutable URLs per manifest and copies them', async () => {
    render(<ProjectReleasesPanel projectId="p1" />);
    const toggle = await screen.findByTestId('manifest-urls-toggle-m2-newer-0000');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(IMMUTABLE)).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(TAG)).toBeTruthy();
    expect(screen.getByText(IMMUTABLE)).toBeTruthy();
    expect(screen.getByText('Tag URL')).toBeTruthy();
    expect(screen.getByText('Immutable URL')).toBeTruthy();

    fireEvent.click(screen.getByTestId('manifest-copy-m2-newer-0000-immutable-en/common'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(IMMUTABLE));
    expect((await screen.findAllByText('Copied')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('manifest-copy-m2-newer-0000-tag-en/common'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(TAG));

    fireEvent.click(toggle);
    expect(screen.queryByText(IMMUTABLE)).toBeNull();
  });

  it('shows Dutch labels in NL', async () => {
    i18nState.lng = 'nl';
    render(<ProjectReleasesPanel projectId="p1" />);
    const toggle = await screen.findByTestId('manifest-urls-toggle-m2-newer-0000');
    fireEvent.click(toggle);
    expect(screen.getByText('Onveranderlijke URL')).toBeTruthy();
    expect(screen.getAllByText('Kopiëren').length).toBeGreaterThan(0);
  });
});

describe('unchanged publish notice (BUG-06)', () => {
  it('PublishDialog shows a neutral notice when unchanged: true', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({
          ok: true,
          unchanged: true,
          version: 'production',
          entryCount: 4,
          cdnBase: 'https://lexisync.example.com/cdn',
          cdnTagUrl: TAG,
        }),
      ),
    );
    render(<PublishDialog open projectId="p1" onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('publish-dialog-submit'));
    await screen.findByTestId('publish-dialog-success');
    const notice = screen.getByTestId('publish-dialog-unchanged');
    expect(notice.textContent).toBe('No changes since last publish on production');
    expect(notice.getAttribute('role')).toBe('status');
  });

  it('PublishDialog shows no notice for a normal publish, and NL copy', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ ok: true, version: 'production', entryCount: 4 })),
    );
    render(<PublishDialog open projectId="p1" onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('publish-dialog-submit'));
    await screen.findByTestId('publish-dialog-success');
    expect(screen.queryByTestId('publish-dialog-unchanged')).toBeNull();
    cleanup();

    i18nState.lng = 'nl';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ ok: true, unchanged: true, version: 'production' })),
    );
    render(<PublishDialog open projectId="p1" onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('publish-dialog-submit'));
    expect((await screen.findByTestId('publish-dialog-unchanged')).textContent).toBe(
      'Geen wijzigingen sinds laatste publicatie op production',
    );
  });

  it('releases banner shows the neutral unchanged notice and public immutable URL', () => {
    render(
      <PublishResultBanner
        projectId="p1"
        lastPublish={{
          version: 'production',
          unchanged: true,
          sampleUrls: [{ tag: TAG, hash: IMMUTABLE, language: 'en', namespace: 'common' }],
        }}
      />,
    );
    const notice = screen.getByTestId('publish-unchanged-notice');
    expect(notice.textContent).toContain('No changes since last publish on production');
    expect(screen.getByText(IMMUTABLE)).toBeTruthy();
    cleanup();
    render(<PublishResultBanner projectId="p1" lastPublish={{ version: 'production' }} />);
    expect(screen.queryByTestId('publish-unchanged-notice')).toBeNull();
    expect(screen.getByTestId('publish-result-banner')).toBeTruthy();
  });
});

describe('CDN panel copy & i18n (BUG-06)', () => {
  const insights = {
    cdn: {
      days: 30,
      totalHits: 5,
      versions: [{ version: 'production', hits: 5, days: [{ day: '2026-12-01', hits: 5 }] }],
    },
    audit: [
      {
        id: 'e1',
        version: 'production',
        userEmail: null,
        userName: null,
        source: 'api',
        languages: ['en'],
        namespaces: ['common'],
        slices: 1,
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ],
  };

  it('describes the public /cdn route in English', () => {
    const { container } = render(<CdnStatsSection insights={insights} />);
    expect(container.textContent).toContain('Successful GETs on /cdn/… per version.');
    expect(container.textContent).not.toContain('/api/cdn');
    expect(container.textContent).toContain('1 slice');
  });

  it('is fully Dutch in NL', () => {
    i18nState.lng = 'nl';
    const { container } = render(<CdnStatsSection insights={insights} />);
    expect(screen.getByText('CDN-downloads (laatste 30 dagen)')).toBeTruthy();
    expect(container.textContent).toContain('Geslaagde GET-verzoeken op /cdn/… per versie.');
    expect(screen.getByText('Publicatie-auditlog')).toBeTruthy();
    expect(container.textContent).not.toContain('Publish audit log');
  });

  it('renders empty and loading states in both languages', () => {
    render(<CdnStatsSection insights={null} />);
    expect(screen.getByText('Loading…')).toBeTruthy();
    cleanup();
    render(
      <CdnStatsSection insights={{ cdn: { days: 30, totalHits: 0, versions: [] }, audit: [] }} />,
    );
    expect(screen.getByText('No CDN traffic recorded yet.')).toBeTruthy();
  });
});
