// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import {
  ProjectReleasesPanel,
  deriveLiveChannels,
  type ManifestRow,
} from './project-releases-panel';
import { buildReleaseTree, type SourceReleaseRow } from './source-releases-panel';

const RELEASES: SourceReleaseRow[] = [
  {
    id: 'r1',
    name: '1.0',
    status: 'frozen',
    frozenAt: '2026-12-20T10:00:00.000Z',
    basedOn: null,
    createdBy: 'dashboard',
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    keyCount: 4,
    pinCount: 8,
    latestPublishedAt: '2026-12-20T10:05:00.000Z',
  },
  {
    id: 'r2',
    name: '2.0',
    status: 'open',
    frozenAt: null,
    basedOn: { id: 'r1', name: '1.0' },
    createdBy: 'dashboard',
    createdAt: '2026-12-21T10:00:00.000Z',
    updatedAt: '2026-12-21T10:00:00.000Z',
    keyCount: 6,
    pinCount: 0,
    latestPublishedAt: null,
  },
];

const MANIFESTS: ManifestRow[] = [
  {
    id: 'm-prod',
    version: 'production',
    status: 'published',
    source: 'publish',
    languages: ['en', 'nl'],
    namespaces: ['common'],
    entryCount: 8,
    restoredFromId: null,
    actorEmail: 'sander@example.com',
    publishedAt: '2026-12-25T10:00:00.000Z',
    createdAt: '2026-12-25T10:00:00.000Z',
    error: null,
    cdnUrls: [
      {
        language: 'en',
        namespace: 'common',
        variantSlug: 'base',
        tag: 'https://app.example/cdn/p1/production/en/common',
        immutable: 'https://app.example/cdn/p1/immutable/abc123/en/common',
        contentHash: 'abc123',
      },
    ],
  },
  {
    id: 'm-rel1',
    version: '1.0',
    status: 'published',
    source: 'publish',
    languages: ['en', 'nl'],
    namespaces: ['common'],
    entryCount: 8,
    restoredFromId: null,
    actorEmail: 'sander@example.com',
    publishedAt: '2026-12-20T10:05:00.000Z',
    createdAt: '2026-12-20T10:05:00.000Z',
    error: null,
  },
];

let calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/api/projects/p1/releases')) {
        return new Response(
          JSON.stringify({
            projectId: 'p1',
            canPublish: true,
            languages: ['en', 'nl'],
            defaultNamespace: 'common',
            releases: RELEASES,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/publish?projectId=p1&manifests=1')) {
        return new Response(JSON.stringify({ manifests: MANIFESTS }), { status: 200 });
      }
      if (url === '/api/publish' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ ok: true, version: body.version, entryCount: 8 }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 200 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Git-style Releases tab (UX-04)', () => {
  it('buildReleaseTree orders children under their basedOn parent with depth', () => {
    const nodes = buildReleaseTree(RELEASES);
    expect(nodes.map((n) => ({ name: n.release.name, depth: n.depth }))).toEqual([
      { name: '1.0', depth: 0 },
      { name: '2.0', depth: 1 },
    ]);
  });

  it('deriveLiveChannels excludes source-release tags and keeps floating channels', () => {
    const channels = deriveLiveChannels('p1', MANIFESTS, new Set(['1.0', '2.0']));
    expect(channels.map((c) => c.version)).toEqual(['production']);
    expect(channels[0].cdnUrl).toBe('https://app.example/cdn/p1/production/en/common');
  });

  it('renders Live channels, Source Releases lineage tree with editor links (no pins modal), and localized History with CDN URLs drawer', async () => {
    render(<ProjectReleasesPanel projectId="p1" />);

    // Section 1: Live channels
    await screen.findByTestId('live-channel-production');
    expect(screen.queryByTestId('live-channel-1.0')).toBeNull();

    // Publish existing channel
    fireEvent.click(screen.getByTestId('publish-channel-production'));
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.url === '/api/publish' &&
            c.init?.method === 'POST' &&
            JSON.parse(String(c.init.body)).version === 'production',
        ),
      ).toBe(true);
    });

    // Section 2: Source Releases tree with direct editor links (no Hotfix-pins modal)
    expect(screen.getByTestId('source-releases-tree')).toBeTruthy();
    expect(screen.getByTestId('source-release-node-1.0').getAttribute('data-depth')).toBe('0');
    expect(screen.getByTestId('source-release-node-2.0').getAttribute('data-depth')).toBe('1');
    expect(screen.getByTestId('edit-hotfix-1.0').getAttribute('href')).toBe(
      '/projects/p1/translations?release=1.0',
    );
    expect(screen.getByTestId('open-release-editor-2.0').getAttribute('href')).toBe(
      '/projects/p1/translations?release=2.0',
    );

    // Section 3: Publication history with BUG-06 CDN URLs drawer
    expect(screen.getByTestId('publication-history-section')).toBeTruthy();
    fireEvent.click(screen.getByTestId('manifest-urls-toggle-m-prod'));
    expect(screen.getByTestId('manifest-urls-m-prod').textContent).toContain(
      'https://app.example/cdn/p1/immutable/abc123/en/common',
    );
  });
});
