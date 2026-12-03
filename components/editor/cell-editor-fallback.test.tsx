// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIEW } from '@/lib/editor-v2/view-settings';

// The CodeMirror chunk never finishes loading: the textarea fallback must carry the edit.
vi.mock('./cm-editor', () => ({
  default: () => {
    throw new Promise(() => {});
  },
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

import { LanguageGrid } from './language-grid';

afterEach(cleanup);

function mount(onSave = vi.fn(async () => true)) {
  render(
    <LanguageGrid
      keys={[
        { id: 'a', identifier: 'a', namespace: 'n', translations: { en: 'A', nl: 'Ah' }, meta: {} },
        { id: 'b', identifier: 'b', namespace: 'n', translations: { en: 'B', nl: '' }, meta: {} },
      ]}
      source="en"
      visible={['nl']}
      hidden={[]}
      view={{ ...DEFAULT_VIEW, group: false }}
      keyColumnWidth={200}
      onKeyColumnWidth={() => {}}
      hasMore={false}
      loadingMore={false}
      onEndReached={() => {}}
      onSave={onSave}
    />,
  );
  return onSave;
}
const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;

describe('cell editor fallback while CodeMirror loads', () => {
  it('typing, Shift+Enter, Enter save and live counter work in the textarea', async () => {
    const onSave = mount();
    act(() => row('a', 'nl').focus());
    fireEvent.keyDown(row('a', 'nl'), { key: 'Enter' });
    const ta = screen.getByTestId('row-editor') as HTMLTextAreaElement;
    expect(ta.tagName).toBe('TEXTAREA');
    expect(document.activeElement).toBe(ta);
    fireEvent.change(ta, { target: { value: 'Hallo\nwereld' } });
    expect(ta.rows).toBe(2);
    expect(row('a', 'nl').querySelector('[data-testid="char-count"]')!.textContent).toBe('12');
    fireEvent.keyDown(ta, { key: 'Enter', shiftKey: true });
    expect(screen.getByTestId('row-editor')).toBeTruthy();
    await act(async () => {
      fireEvent.keyDown(ta, { key: 'Enter' });
    });
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a' }),
      'nl',
      'Hallo\nwereld',
      'active',
    );
    expect(document.activeElement).toBe(row('b', 'nl'));
  });

  it('Escape cancels and blur saves', async () => {
    const onSave = mount();
    fireEvent.doubleClick(row('b', 'nl'));
    fireEvent.change(screen.getByTestId('row-editor'), { target: { value: 'x' } });
    fireEvent.keyDown(screen.getByTestId('row-editor'), { key: 'Escape' });
    expect(screen.queryByTestId('row-editor')).toBeNull();
    fireEvent.doubleClick(row('b', 'nl'));
    fireEvent.change(screen.getByTestId('row-editor'), { target: { value: 'Bee' } });
    await act(async () => {
      fireEvent.blur(screen.getByTestId('row-editor'));
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b' }),
      'nl',
      'Bee',
      'active',
    );
  });
});
