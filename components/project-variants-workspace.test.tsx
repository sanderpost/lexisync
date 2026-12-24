// @vitest-environment jsdom
/** UI-10: dedicated project Variants tab workspace. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const i18nState = vi.hoisted(() => ({ lng: 'nl' }));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', async () =>
  (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => i18nState.lng),
);

import { ProjectVariantsWorkspace } from './project-variants-workspace';

const VARIANTS = [
  {
    id: 'v1',
    slug: 'tickets',
    name: 'Tickets',
    parentId: null,
    parentSlug: null,
    terminologyInstruction: 'Use ticket',
    archivedAt: null,
    overrideCount: 2,
    glossaryTermCount: 1,
    childrenCount: 1,
    staleCount: 1,
    draftCount: 1,
  },
  {
    id: 'v2',
    slug: 'acme',
    name: 'Acme',
    parentId: 'v1',
    parentSlug: 'tickets',
    terminologyInstruction: null,
    archivedAt: null,
    overrideCount: 1,
    glossaryTermCount: 0,
    childrenCount: 0,
    staleCount: 0,
    draftCount: 0,
  },
];

let variants: any[] = [];
let calls: { url: string; method: string; body: any }[] = [];

function json(body: any, ok = true) {
  return Promise.resolve({ ok, status: ok ? 200 : 400, json: async () => body });
}

beforeEach(() => {
  i18nState.lng = 'nl';
  variants = VARIANTS.map((v) => ({ ...v }));
  calls = [];
  window.history.replaceState(null, '', '/projects/p1/variants');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      if (url === '/api/projects/p1/variants' && method === 'GET') {
        return json({
          canManage: true,
          canTranslate: true,
          languages: [
            { code: 'en', name: 'English', isSource: true },
            { code: 'nl', name: 'Nederlands', isSource: false },
          ],
          variants,
        });
      }
      if (url === '/api/projects/p1/variants' && method === 'POST') {
        variants.push({
          ...VARIANTS[0],
          id: 'v3',
          slug: body.slug,
          name: body.name,
          childrenCount: 0,
        });
        return json({ variant: {} });
      }
      if (url.endsWith('/quality')) {
        return json({ missingOverrides: [{}, {}], summary: { missingCount: 2 } });
      }
      if (url.includes('/resolved')) {
        return json({
          entries: [
            {
              keyId: 'k1',
              key: 'open',
              namespace: 'common',
              languageCode: 'en',
              value: 'Open tickets',
              source: 'variant',
              stale: false,
              inheritedValue: 'Open issues',
              inheritedSource: 'base',
              override: { contentStatus: 'draft' },
            },
            {
              keyId: 'k2',
              key: 'save',
              namespace: 'common',
              languageCode: 'en',
              value: 'Save changes',
              source: 'base',
              stale: false,
            },
          ],
        });
      }
      if (url.includes('/glossary') && method === 'GET') {
        return json({
          terms: [
            {
              id: 't1',
              sourceTerm: 'issue',
              targetTerm: 'ticket',
              languageCode: null,
              kind: 'required',
              caseSensitive: false,
            },
          ],
        });
      }
      if (url.endsWith('/generate')) {
        return json(
          body?.dryRun ? { totalKeys: 3, totalPairs: 4, languages: ['en'] } : { itemCount: 4 },
        );
      }
      if (method === 'DELETE' && url.includes('archive=true')) {
        variants = variants.filter((v) => !url.includes('/' + v.slug + '?'));
        return json({ archived: true });
      }
      return json({});
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RAW_KEY = /\b(contentVariants|projectTabs|settingsNav)\.[A-Za-z]/;

describe('ProjectVariantsWorkspace (UI-10)', () => {
  it('lists Base and variants with inheritance chains and summary pills (NL), no raw keys', async () => {
    render(<ProjectVariantsWorkspace projectId="p1" />);
    expect((await screen.findByTestId('variants-base-root')).textContent).toContain('Basis');
    const tickets = await screen.findByTestId('variant-overview-tickets');
    expect(screen.getByTestId('variant-chain-tickets').textContent).toBe('Basistickets');
    expect(screen.getByTestId('variant-chain-acme').textContent).toBe('Basisticketsacme');
    expect(tickets.textContent).toContain('2 overrides');
    expect(tickets.textContent).toContain('1 concepten');
    expect(tickets.textContent).toContain('1 verouderd');
    await waitFor(() => expect(tickets.textContent).toContain('2 ontbrekend'));
    expect(tickets.textContent).toContain('1 regels');
    expect(screen.getByTestId('new-content-variant-btn').textContent).toContain('Nieuwe variant');
    expect(document.body.textContent).not.toMatch(RAW_KEY);
  });

  it('shows the inherited value next to the override and switches sub-tabs', async () => {
    render(<ProjectVariantsWorkspace projectId="p1" />);
    await screen.findByTestId('variant-detail');
    expect(screen.getByTestId('variant-subtab-overrides').getAttribute('aria-selected')).toBe(
      'true',
    );
    expect((await screen.findByTestId('variant-inherited-common-open-en')).textContent).toContain(
      'Open issues',
    );
    expect(screen.getByTestId('variant-inherited-common-save-en').textContent).toContain(
      'Save changes',
    );
    expect(
      calls.some(
        (c) =>
          c.url.includes('/variants/tickets/resolved') && c.url.includes('includeInherited=true'),
      ),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Concept activeren' })).toBeTruthy();

    fireEvent.click(screen.getByTestId('variant-subtab-terminology'));
    expect(await screen.findByTestId('variant-glossary-card')).toBeTruthy();
    const form = screen.getByTestId('variant-glossary-add-form');
    for (const label of ['Bronterm', 'Doelterm', 'Taal (optioneel)', 'Regeltype']) {
      expect(within(form).getByLabelText(label)).toBeTruthy();
    }
    expect(within(form).getByLabelText('Hoofdlettergevoelig')).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Regel toevoegen' })).toBeTruthy();
    expect((await screen.findByTestId('variant-term-t1')).textContent).toContain('issue');

    fireEvent.click(screen.getByTestId('variant-generate-btn'));
    expect((await screen.findByTestId('variant-generate-preview')).textContent).toContain('3');
    fireEvent.click(screen.getByTestId('variant-generate-confirm-btn'));
    await waitFor(() =>
      expect(calls.filter((c) => c.url.endsWith('/generate')).map((c) => c.body.dryRun)).toEqual([
        true,
        false,
      ]),
    );

    fireEvent.click(screen.getByTestId('variant-subtab-settings'));
    const slug = (await screen.findByLabelText('Slug (API & CDN)')) as HTMLInputElement;
    expect(slug.value).toBe('tickets');
    expect(slug.disabled).toBe(true);
    expect(screen.getByTestId('variant-cdn-path').textContent).toContain(
      '/cdn/p1/{version}/variants/tickets/{lng}/{ns}',
    );
    expect(screen.getByTestId('variant-sdk-snippet').textContent).toBe('variant: "tickets"');
    expect(document.body.textContent).not.toMatch(RAW_KEY);
  });

  it('selects a child variant from the overview', async () => {
    render(<ProjectVariantsWorkspace projectId="p1" />);
    fireEvent.click(await screen.findByTestId('variant-overview-acme'));
    await waitFor(() =>
      expect(screen.getByTestId('variant-detail-chain').textContent).toBe('Basisticketsacme'),
    );
    fireEvent.click(screen.getByTestId('variant-subtab-settings'));
    expect(screen.getByTestId('variant-cdn-path').textContent).toContain('/variants/acme/');
  });

  it('creates a variant from the + New variant panel', async () => {
    i18nState.lng = 'en';
    render(<ProjectVariantsWorkspace projectId="p1" />);
    fireEvent.click(await screen.findByTestId('new-content-variant-btn'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Help Desk' } });
    expect((screen.getByLabelText('Slug (API & CDN)') as HTMLInputElement).value).toBe('help-desk');
    fireEvent.submit(screen.getByLabelText('Name').closest('form')!);
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.url === '/api/projects/p1/variants')).toBe(
        true,
      ),
    );
    expect(await screen.findByTestId('variant-overview-help-desk')).toBeTruthy();
    expect(await screen.findByText('Created content variant "Help Desk".')).toBeTruthy();
  });

  it('saves settings and archives the selected variant after confirmation', async () => {
    i18nState.lng = 'en';
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ProjectVariantsWorkspace projectId="p1" />);
    await screen.findByTestId('variant-detail');
    fireEvent.click(screen.getByTestId('variant-subtab-settings'));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Tickets EU' } });
    fireEvent.click(screen.getByTestId('variant-settings-save'));
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.method === 'PATCH' &&
            c.url === '/api/projects/p1/variants/tickets' &&
            c.body.name === 'Tickets EU',
        ),
      ).toBe(true),
    );
    fireEvent.click(screen.getByTestId('variant-archive-btn'));
    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === 'DELETE' && c.url.includes('/variants/tickets?archive=true'),
        ),
      ).toBe(true),
    );
  });

  it('shows an empty state with a create CTA when there are no variants', async () => {
    variants = [];
    i18nState.lng = 'en';
    render(<ProjectVariantsWorkspace projectId="p1" />);
    const empty = await screen.findByTestId('variants-empty-state');
    expect(empty.textContent).toContain('No content variants yet.');
    expect(within(empty).getByTestId('empty-new-content-variant-btn').textContent).toContain(
      'New variant',
    );
    expect(document.body.textContent).not.toMatch(RAW_KEY);
  });
});
