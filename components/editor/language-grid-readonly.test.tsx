// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within, act } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIEW } from '@/lib/editor-v2/view-settings';
import { editorAccess } from '@/lib/editor-v2/access';
import { principalFrom } from '@/lib/permissions';
import type { CatalogKey } from './use-catalog';

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { polyfillLayout } from './cm-test-helpers';
import { LanguageGrid } from './language-grid';

polyfillLayout();

const KEYS: CatalogKey[] = [
  {
    id: 'k1',
    identifier: 'common.k1',
    namespace: 'common',
    translations: { en: 'Hello', nl: 'Hallo', de: 'Hallo' },
    meta: {},
  },
];

function setup(access: ReturnType<typeof editorAccess> | undefined) {
  const onSave = vi.fn(async () => true);
  const onReview = vi.fn(async () => true);
  render(
    <LanguageGrid
      keys={KEYS}
      source="en"
      visible={['nl', 'de']}
      hidden={[]}
      view={DEFAULT_VIEW}
      keyColumnWidth={280}
      onKeyColumnWidth={() => {}}
      hasMore={false}
      loadingMore={false}
      onEndReached={() => {}}
      onSave={onSave}
      onReview={onReview}
      access={access}
    />,
  );
  return { onSave, onReview };
}

const row = (lang: string) =>
  document.querySelector<HTMLElement>('[data-row-id="c:k1:' + lang + '"]')!;
afterEach(cleanup);

describe('read-only languages in the grid (P2-02)', () => {
  it('a translator edits their language; the others are marked read-only and do not open an editor', async () => {
    setup(editorAccess(principalFrom('translator', ['nl'])));
    expect(row('nl').dataset.readonly).toBeUndefined();
    for (const lang of ['en', 'de']) {
      expect(row(lang).dataset.readonly, lang).toBe('true');
      expect(row(lang).getAttribute('aria-readonly')).toBe('true');
      expect(within(row(lang)).getByTestId('row-readonly')).toBeTruthy();
      expect(row(lang).getAttribute('aria-label')).toContain('alleen lezen');
      fireEvent.doubleClick(row(lang));
      act(() => row(lang).focus());
      fireEvent.keyDown(row(lang), { key: 'Enter' });
      expect(screen.queryByTestId('cm-editor'), lang).toBeNull();
    }
    expect(within(row('nl')).queryByTestId('row-readonly')).toBeNull();
    fireEvent.doubleClick(row('nl'));
    expect(await screen.findAllByTestId('cm-editor')).toHaveLength(1);
  });

  it('a viewer edits nothing; without access info everything is editable', async () => {
    setup(editorAccess(principalFrom('viewer')));
    expect(document.querySelectorAll('[data-readonly="true"]')).toHaveLength(3);
    fireEvent.doubleClick(row('nl'));
    expect(screen.queryByTestId('cm-editor')).toBeNull();
    cleanup();
    setup(undefined);
    expect(document.querySelectorAll('[data-readonly="true"]')).toHaveLength(0);
    fireEvent.doubleClick(row('nl'));
    expect(await screen.findAllByTestId('cm-editor')).toHaveLength(1);
  });

  it('reviewing is only for the languages of a reviewer', () => {
    const { onReview } = setup(editorAccess(principalFrom('reviewer', ['nl'])));
    act(() => row('de').focus());
    fireEvent.keyDown(row('de'), { key: 'r' });
    expect(onReview).not.toHaveBeenCalled();
    act(() => row('nl').focus());
    fireEvent.keyDown(row('nl'), { key: 'r' });
    expect(onReview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'k1' }),
      'nl',
      'approve',
      'Hallo',
    );
  });
});
