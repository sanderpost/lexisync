// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import React from 'react';
import { EditorGrid } from './editor-grid';

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
  }),
}));

afterEach(() => cleanup());

const rows = [
  { id: 'k1', identifier: 'hello.world', translations: { en: 'Hello', nl: 'Hallo' } },
  {
    id: 'k2',
    identifier: 'bye.world',
    translations: { en: 'Bye', nl: '' },
    meta: { nl: { stale: true } },
  },
];

describe('EditorGrid', () => {
  it('renders grid role with row/col counts', () => {
    render(
      <EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="comfortable" />,
    );
    const grid = screen.getByTestId('editor-grid');
    expect(grid.getAttribute('role')).toBe('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe(String(rows.length + 1));
    expect(grid.getAttribute('aria-colcount')).toBe('3');
  });

  it('renders rows and cells with data attributes', () => {
    render(
      <EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="comfortable" />,
    );
    expect(screen.getAllByTestId('editor-row').length).toBe(rows.length);
    expect(screen.getAllByTestId('editor-cell').length).toBe(rows.length * 2);
    expect(screen.getAllByTestId('editor-cell')[0].getAttribute('data-lang')).toBe('en');
  });

  it('marks empty target cells with a subtle warning state', () => {
    render(
      <EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="comfortable" />,
    );
    const cells = screen.getAllByTestId('editor-cell');
    const nlCell = cells.find(
      (c) =>
        c.getAttribute('data-lang') === 'nl' &&
        c.closest('[data-testid="editor-row"]')?.textContent?.includes('bye.world'),
    );
    expect(nlCell?.getAttribute('data-empty')).toBe('true');
    expect(nlCell?.getAttribute('aria-label')).toContain('missing translation');
    const textarea = nlCell?.querySelector('textarea');
    expect(textarea?.className).toContain('border-amber-300');
    expect(textarea?.className).toContain('bg-amber-50/40');
  });

  it('badge is absolutely positioned so it never shifts the textarea', () => {
    render(
      <EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="comfortable" />,
    );
    const cells = screen.getAllByTestId('editor-cell');
    const nlCell = cells.find(
      (c) =>
        c.getAttribute('data-lang') === 'nl' &&
        c.closest('[data-testid="editor-row"]')?.textContent?.includes('bye.world'),
    );
    const badgeWrap = nlCell?.querySelector('div');
    expect(badgeWrap?.className).toContain('absolute');
    expect(badgeWrap?.className).not.toContain('mb-1');
    const textarea = nlCell?.querySelector('textarea');
    expect(textarea?.className).toContain('min-h-[2rem]');
  });

  it('compact density hides the badge so rows do not overflow', () => {
    render(<EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="compact" />);
    const cells = screen.getAllByTestId('editor-cell');
    const nlCell = cells.find(
      (c) =>
        c.getAttribute('data-lang') === 'nl' &&
        c.closest('[data-testid="editor-row"]')?.textContent?.includes('bye.world'),
    );
    expect(nlCell?.getAttribute('data-empty')).toBe('true');
    expect(nlCell?.textContent).not.toContain('missing');
    const textarea = nlCell?.querySelector('textarea');
    expect(textarea?.className).toContain('border-amber-300');
    expect(textarea?.className).not.toContain('mb-1');
  });

  it('roving tabindex: only focused cell is tabbable', () => {
    render(
      <EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="comfortable" />,
    );
    const gridcells = screen.getAllByRole('gridcell');
    const tabbableCells = gridcells.filter((c) => c.getAttribute('tabindex') === '0');
    expect(tabbableCells.length).toBe(1);
  });

  it('keyboard navigation moves focus', () => {
    render(
      <EditorGrid rows={rows} visibleLangs={['en', 'nl']} refLang="en" density="comfortable" />,
    );
    const grid = screen.getByTestId('editor-grid');
    fireEvent.keyDown(grid, { key: 'ArrowDown' });
    // After down, focused row 1 col 0 -> key cell in row 2 tabbable
    const tabbable = screen
      .getAllByRole('gridcell')
      .filter((c) => c.getAttribute('tabindex') === '0');
    expect(tabbable.length).toBe(1);
  });

  it('empty rows still renders grid', () => {
    render(<EditorGrid rows={[]} visibleLangs={['en']} refLang="en" density="compact" />);
    const grid = screen.getByTestId('editor-grid');
    expect(grid.getAttribute('aria-rowcount')).toBe('1');
    expect(screen.queryAllByTestId('editor-row').length).toBe(0);
  });

  it('density affects cell padding class', () => {
    const { unmount } = render(
      <EditorGrid rows={rows} visibleLangs={['en']} refLang="en" density="compact" />,
    );
    expect(screen.getAllByTestId('editor-cell')[0].className).toContain('px-2');
    unmount();
    render(<EditorGrid rows={rows} visibleLangs={['en']} refLang="en" density="comfortable" />);
    expect(screen.getAllByTestId('editor-cell')[0].className).toContain('px-3');
  });
});

describe('EditorGrid sections (single continuous table)', () => {
  const sections = [
    {
      name: 'auth',
      rows: [
        {
          id: 'a1',
          identifier: 'auth.login',
          namespace: 'auth',
          translations: { en: 'Login', nl: 'Inloggen' },
        },
      ],
    },
    {
      name: 'common',
      rows: [
        {
          id: 'c1',
          identifier: 'common.save',
          namespace: 'common',
          translations: { en: 'Save' },
        },
        {
          id: 'c2',
          identifier: 'common.cancel',
          namespace: 'common',
          translations: { en: 'Cancel' },
        },
      ],
    },
  ];

  it('renders one full-width subsection header per namespace with name, count and anchor', () => {
    render(
      <EditorGrid sections={sections} visibleLangs={['en', 'nl']} refLang="en" density="compact" />,
    );
    expect(screen.getByTestId('translations-table')).toBeTruthy();
    const headers = screen.getAllByTestId('namespace-section-header');
    expect(headers.length).toBe(2);
    expect(headers[0].textContent).toContain('auth');
    expect(headers[0].textContent).toContain('1 key');
    expect(headers[1].textContent).toContain('common');
    expect(headers[1].textContent).toContain('2 keys');
    expect(headers[0].getAttribute('aria-label')).toBe('auth, 1 key');
    const anchors = screen.getAllByTestId('namespace-anchor');
    expect(anchors.length).toBe(2);
    expect(anchors[0].getAttribute('href')).toBe('#ns-auth');
    expect(screen.getAllByTestId('editor-row').length).toBe(3);
  });

  it('drops empty namespace sections', () => {
    render(
      <EditorGrid
        sections={[{ name: 'empty', rows: [] }, ...sections]}
        visibleLangs={['en']}
        refLang="en"
        density="compact"
      />,
    );
    expect(screen.queryByText('empty')).toBeNull();
    expect(screen.getAllByTestId('namespace-section-header').length).toBe(2);
  });

  it('renders the infinite-scroll sentinel at the bottom when a load callback is given', () => {
    render(
      <EditorGrid
        sections={sections}
        visibleLangs={['en']}
        refLang="en"
        density="compact"
        hasMore
        onEndReached={() => {}}
      />,
    );
    expect(screen.getByTestId('infinite-scroll-sentinel')).toBeTruthy();
  });

  it('anchor click updates the URL hash', () => {
    render(<EditorGrid sections={sections} visibleLangs={['en']} refLang="en" density="compact" />);
    fireEvent.click(screen.getAllByTestId('namespace-anchor')[0]);
    expect(window.location.hash).toBe('#ns-auth');
  });
});
