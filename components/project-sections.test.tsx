// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const t = (key: string, opts?: any) =>
  String(opts?.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ''));
const i18n = { language: 'en' };
vi.mock('react-i18next', async () => {
  const editor = (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => 'en');
  return {
    useTranslation: (ns?: string) => (ns === 'editor' ? editor.useTranslation(ns) : { t, i18n }),
  };
});
vi.mock('@/components/project-quality-panel', () => ({ ProjectQualityPanel: () => null }));
vi.mock('@/components/project-intelligence-panel', () => ({
  ProjectIntelligencePanel: () => null,
}));
vi.mock('@/components/editor/editor-grid', () => ({ EditorGrid: () => null }));

import { CatalogEditor } from './catalog-editor';
import { ProjectCdnPanel } from './project-cdn-panel';
import { ProjectReleasesPanel } from './project-releases-panel';

const MANIFESTS = [
  {
    id: 'm2-newer-0000',
    version: 'production',
    status: 'published',
    source: 'editor',
    languages: ['en', 'nl'],
    namespaces: ['common'],
    entryCount: 12,
    restoredFromId: null,
    actorEmail: 'a@x.test',
    publishedAt: '2026-12-02T10:00:00.000Z',
    createdAt: '2026-12-02T10:00:00.000Z',
    error: null,
  },
  {
    id: 'm1-older-0000',
    version: 'production',
    status: 'published',
    source: 'api',
    languages: ['en'],
    namespaces: ['common'],
    entryCount: 10,
    restoredFromId: null,
    actorEmail: null,
    publishedAt: '2026-12-01T10:00:00.000Z',
    createdAt: '2026-12-01T10:00:00.000Z',
    error: null,
  },
];
const INSIGHTS = {
  cdn: {
    days: 30,
    totalHits: 1234,
    versions: [{ version: 'production', hits: 1200, days: [{ day: '2026-12-01', hits: 7 }] }],
  },
  audit: [
    {
      id: 'e1',
      version: 'production',
      userEmail: 'a@x.test',
      userName: 'Ann',
      source: 'editor',
      languages: ['en', 'nl'],
      namespaces: ['common'],
      slices: 2,
      createdAt: '2026-12-02T10:00:00.000Z',
    },
  ],
};
const CATALOG = {
  project: { id: 'p1', name: 'My App', referenceLng: 'en' },
  languages: [{ code: 'en', name: 'English', isSource: true }],
  namespaces: [],
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let rollbackStatus = 200;
const calls: string[] = [];
beforeEach(() => {
  calls.length = 0;
  rollbackStatus = 200;
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (url.includes('/insights')) return json(INSIGHTS);
      if (url.includes('manifests=1')) return json({ manifests: MANIFESTS });
      if (url.includes('compareA=')) {
        return json({
          a: { id: 'm1', version: 'production', createdAt: '', entryCount: 10 },
          b: { id: 'm2', version: 'production', createdAt: '', entryCount: 12 },
          summary: { added: 2, removed: 0, changed: 1, unchanged: 9 },
          added: [
            { namespace: 'common', identifier: 'new.key', languageCode: 'nl', value: 'Nieuw' },
          ],
          removed: [],
          changed: [
            { namespace: 'common', identifier: 'hi', languageCode: 'nl', from: 'Hoi', to: 'Hallo' },
          ],
        });
      }
      if (url === '/api/publish' && init?.method === 'POST') {
        return rollbackStatus === 200
          ? json({ version: 'production', manifestId: 'm1-older-0000', entryCount: 10, slices: 1 })
          : json({ error: 'Storage offline' }, rollbackStatus);
      }
      if (url.startsWith('/api/catalog')) return json(CATALOG);
      return json({});
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Releases section (standalone, Editor v2 route)', () => {
  it('lists manifests, diffs A (older) against B (newer) and restores to CDN', async () => {
    render(<ProjectReleasesPanel projectId="p1" />);
    expect(screen.getByTestId('releases-panel')).toBeTruthy();
    const rows = await screen.findAllByRole('button', { name: 'Restore to CDN' });
    expect(rows).toHaveLength(2);
    expect(calls).toContain('GET /api/publish?projectId=p1&manifests=1&limit=40');
    expect(calls.some((c) => c.startsWith('GET /api/catalog'))).toBe(false);
    const [a, b] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect([a.value, b.value]).toEqual(['m1-older-0000', 'm2-newer-0000']);

    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    expect(await screen.findByText('+2 added')).toBeTruthy();
    expect(screen.getByText('Hallo')).toBeTruthy();
    expect(screen.getByText(/new\.key/)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Use as B' })[1]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Use as A' })[0]);
    expect([a.value, b.value]).toEqual(['m2-newer-0000', 'm1-older-0000']);

    fireEvent.click(rows[1]);
    expect(await screen.findByText(/CDN live — version/)).toBeTruthy();
    expect(screen.getByText(/restored from manifest m1-older/)).toBeTruthy();
    expect(calls.filter((c) => c.includes('manifests=1'))).toHaveLength(2);
    expect(calls.some((c) => c.includes('/insights'))).toBe(false);
  });

  it('shows the rollback error and leaves the banner closed', async () => {
    rollbackStatus = 500;
    render(<ProjectReleasesPanel projectId="p1" />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Restore to CDN' }))[0]);
    expect(await screen.findByText('Storage offline')).toBeTruthy();
    expect(screen.queryByText(/CDN live/)).toBeNull();
  });
});

describe('CDN stats & audit section (standalone, Editor v2 route)', () => {
  it('loads insights itself and renders downloads and the audit log', async () => {
    render(<ProjectCdnPanel projectId="p1" />);
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(await screen.findByText('1,234')).toBeTruthy();
    expect(screen.getByText('2026-12-01: 7')).toBeTruthy();
    expect(screen.getByText('Ann')).toBeTruthy();
    expect(calls).toEqual(['GET /api/projects/p1/insights?days=30']);
  });
});

describe('v1 CatalogEditor (flag off) uses the same sections', () => {
  it('keeps the v1 header and tab strip, shared state and a refresh after rollback', async () => {
    render(<CatalogEditor projectId="p1" initialTab="releases" />);
    expect(await screen.findByRole('heading', { name: 'My App' })).toBeTruthy();
    const strip = screen.getByRole('button', { name: 'Releases & history' }).parentElement!;
    expect(within(strip).getAllByRole('button')).toHaveLength(5);
    await screen.findAllByRole('button', { name: 'Restore to CDN' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Use as A' })[0]);

    fireEvent.click(screen.getByRole('button', { name: 'CDN stats & audit' }));
    expect(await screen.findByText('1,234')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Releases & history' }));
    await screen.findAllByRole('button', { name: 'Restore to CDN' });
    const [a] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(a.value).toBe('m2-newer-0000');

    const insightsBefore = calls.filter((c) => c.includes('/insights')).length;
    fireEvent.click(screen.getAllByRole('button', { name: 'Restore to CDN' })[0]);
    expect(await screen.findByText(/CDN live — version/)).toBeTruthy();
    await waitFor(() =>
      expect(calls.filter((c) => c.includes('/insights')).length).toBe(insightsBefore + 1),
    );
  });
});
