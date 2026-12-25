// @vitest-environment jsdom
/** UX-03: Quality tab readiness pills, deep links, bulk preview and NL/EN copy. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { ProjectQualityPanel } from './project-quality-panel';

const status = {
  referenceLng: 'en',
  ready: false,
  languages: [
    {
      language: 'en',
      isReference: true,
      keys: 4,
      filled: 4,
      empty: 0,
      stale: 0,
      unapproved: 0,
      errors: 0,
      warnings: 0,
      ready: true,
    },
    {
      language: 'nl',
      isReference: false,
      keys: 4,
      filled: 4,
      empty: 0,
      stale: 2,
      unapproved: 1,
      errors: 0,
      warnings: 0,
      ready: false,
    },
    {
      language: 'de',
      isReference: false,
      keys: 4,
      filled: 3,
      empty: 1,
      stale: 0,
      unapproved: 0,
      errors: 1,
      warnings: 0,
      ready: false,
    },
  ],
};

let previewMatched = 12;
const calls: { url: string; body?: any }[] = [];

function json(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, json: async () => data });
}

beforeEach(async () => {
  calls.length = 0;
  previewMatched = 12;
  await i18next.changeLanguage('nl');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.includes('op=fast_status')) return json(status);
      if (url.includes('op=bulk_preview')) {
        return json({
          matched: previewMatched,
          sample: Array.from({ length: Math.min(10, previewMatched) }, (_, i) => ({
            namespace: 'common',
            identifier: `key${i}`,
            languageCode: 'nl',
            origin: 'ai',
            reviewStatus: 'unreviewed',
            value: `waarde ${i}`,
          })),
        });
      }
      if (body?.op === 'bulk') {
        previewMatched = 0;
        return json({ matched: 12, ok: 12, failed: 0 });
      }
      if (url.includes('op=issues')) return json({ issues: [], nextCursor: null });
      return json({});
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Quality readiness table (UX-03)', () => {
  it('shows Ready / Needs review / Not ready pills in Dutch', async () => {
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl', 'de']} />);
    await screen.findByTestId('quality-pill-en');
    expect(screen.getByTestId('quality-pill-en').textContent).toBe('Gereed');
    expect(screen.getByTestId('quality-pill-en').getAttribute('data-state')).toBe('ready');
    expect(screen.getByTestId('quality-pill-nl').textContent).toBe('Te reviewen');
    expect(screen.getByTestId('quality-pill-nl').getAttribute('data-state')).toBe('needsReview');
    expect(screen.getByTestId('quality-pill-de').textContent).toBe('Geblokkeerd');
    expect(screen.getByTestId('quality-pill-de').getAttribute('data-state')).toBe('blocked');
    expect(screen.getByText('Kwaliteit & review')).toBeTruthy();
  });

  it('shows the pills in English', async () => {
    await i18next.changeLanguage('en');
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl', 'de']} />);
    await screen.findByTestId('quality-pill-en');
    expect(screen.getByTestId('quality-pill-en').textContent).toBe('Ready');
    expect(screen.getByTestId('quality-pill-nl').textContent).toBe('Needs review');
    expect(screen.getByTestId('quality-pill-de').textContent).toBe('Not ready');
    expect(screen.getByText('Quality & review')).toBeTruthy();
  });

  it('links non-zero cells and the language code into the Translations editor', async () => {
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl', 'de']} />);
    await screen.findByTestId('quality-pill-nl');
    const href = (id: string) => screen.getByTestId(id).getAttribute('href');
    expect(href('quality-lang-nl')).toBe('/projects/p1/translations?lang=nl');
    expect(href('quality-stale-nl')).toBe('/projects/p1/translations?lang=nl&flag=stale');
    expect(href('quality-unapproved-nl')).toBe(
      '/projects/p1/translations?lang=nl&status=needs_review',
    );
    expect(href('quality-pill-nl')).toBe('/projects/p1/translations?lang=nl&status=needs_review');
    expect(href('quality-empty-de')).toBe('/projects/p1/translations?lang=de&status=untranslated');
    expect(href('quality-errors-de')).toBe('/projects/p1/translations?lang=de&flag=issues');
    // Zero cells are plain text, not links.
    expect(screen.getByTestId('quality-empty-nl').tagName).toBe('SPAN');
    expect(screen.getByTestId('quality-stale-de').tagName).toBe('SPAN');
    expect(screen.getByTestId('quality-pill-en').tagName).toBe('SPAN');
  });
});

describe('Quality bulk preview (UX-03)', () => {
  it('defaults Origin to Any and previews matching rows with counted buttons', async () => {
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl']} />);
    const approve = await screen.findByTestId('quality-bulk-approve');
    const origin = screen.getByLabelText('Herkomst') as HTMLSelectElement;
    expect(origin.value).toBe('');
    await waitFor(() => expect(approve.textContent).toBe('Goedkeuren (12)'));
    expect(screen.getByTestId('quality-bulk-reject').textContent).toBe('Afwijzen (12)');
    expect(screen.getByTestId('quality-bulk-reopen').textContent).toBe('Heropenen (12)');
    expect((approve as HTMLButtonElement).disabled).toBe(false);
    const previewCalls = calls.filter((c) => c.url.includes('op=bulk_preview'));
    expect(previewCalls[0].url).toBe('/api/quality?projectId=p1&op=bulk_preview');
    const preview = screen.getByTestId('quality-bulk-preview');
    expect(within(preview).getAllByTestId('quality-bulk-preview-row')).toHaveLength(10);
    expect(screen.getByTestId('quality-bulk-preview-more').textContent).toBe('+2 meer');
    expect(preview.textContent).toContain('12 overeenkomende rijen worden aangepast');
  });

  it('passes the selected language and origin to the preview', async () => {
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl']} />);
    await screen.findByTestId('quality-bulk-approve');
    fireEvent.change(screen.getByLabelText('Herkomst'), { target: { value: 'human' } });
    await waitFor(() =>
      expect(
        calls.some((c) => c.url === '/api/quality?projectId=p1&op=bulk_preview&origin=human'),
      ).toBe(true),
    );
  });

  it('disables the bulk buttons when nothing matches', async () => {
    previewMatched = 0;
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl']} />);
    await screen.findByText('Geen rijen komen overeen met de gekozen filters.');
    for (const a of ['approve', 'reject', 'reopen']) {
      expect((screen.getByTestId(`quality-bulk-${a}`) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByTestId('quality-bulk-approve').textContent).toBe('Goedkeuren');
  });

  it('refreshes the preview after a bulk action', async () => {
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl']} />);
    const approve = await screen.findByTestId('quality-bulk-approve');
    await waitFor(() => expect(approve.textContent).toBe('Goedkeuren (12)'));
    const before = calls.filter((c) => c.url.includes('op=bulk_preview')).length;
    fireEvent.click(approve);
    await waitFor(() =>
      expect(calls.filter((c) => c.url.includes('op=bulk_preview')).length).toBeGreaterThan(before),
    );
    await screen.findByText('Geen rijen komen overeen met de gekozen filters.');
  });

  it('uses English button labels', async () => {
    await i18next.changeLanguage('en');
    render(<ProjectQualityPanel projectId="p1" languages={['en', 'nl']} />);
    const approve = await screen.findByTestId('quality-bulk-approve');
    await waitFor(() => expect(approve.textContent).toBe('Approve (12)'));
    expect((screen.getByLabelText('Origin') as HTMLSelectElement).value).toBe('');
  });
});
