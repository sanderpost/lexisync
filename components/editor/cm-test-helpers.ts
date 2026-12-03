/**
 * Test helpers for the CodeMirror cell editor in jsdom (no layout engine).
 * Imported by tests only.
 */
import { EditorView } from '@codemirror/view';
import { act, fireEvent, screen } from '@testing-library/react';

export function polyfillLayout() {
  const rect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    width: 0,
    height: 0,
    toJSON() {},
  });
  const R = Range.prototype as unknown as Record<string, unknown>;
  if (!R.getClientRects)
    R.getClientRects = () => ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: [][Symbol.iterator],
    });
  if (!R.getBoundingClientRect) R.getBoundingClientRect = rect;
}

/** Wait until the lazy CodeMirror editor is mounted and return its view. */
export async function cmView(): Promise<EditorView> {
  const dom = await screen.findByTestId('cm-editor');
  const view = EditorView.findFromDOM(dom);
  if (!view) throw new Error('no EditorView');
  return view;
}

/** Replace the whole document, as if typed. */
export async function cmType(text: string) {
  const view = await cmView();
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
  return view;
}

/** Press a key inside the editor (keymaps run on keydown of contentDOM). */
export async function cmKey(key: string, init: KeyboardEventInit & { code?: string } = {}) {
  const view = await cmView();
  await act(async () => {
    fireEvent.keyDown(view.contentDOM, { key, ...init });
  });
  return view;
}
