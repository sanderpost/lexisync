'use client';

import { defaultKeymap, history, historyKeymap, insertNewline } from '@codemirror/commands';
import { EditorSelection, EditorState, Prec } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  WidgetType,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { sourcePlaceholder, tokenRegExp } from '@/lib/editor-v2/live-checks';
import { isAiCombo } from '@/lib/editor-v2/shortcuts';

export type FinishHow = 'enter' | 'draft' | 'blur' | 'cancel';

export type CellEditorProps = {
  initial: string;
  label: string;
  /** Source text, for Alt+Shift+1..9 placeholder insertion. */
  source?: string;
  onChange: (value: string) => void;
  onFinish: (value: string, how: FinishHow) => void;
  /** Alt+1..9 (ED-9): accept Assist suggestion n. */
  onAssist?: (n: number) => void;
  /** ED-10: Mod+G asks for an AI suggestion. */
  onAi?: () => void;
  /** An accepted suggestion to apply to the open editor (bump `n` to re-apply). */
  command?: EditorCommand | null;
};

export type EditorCommand = { mode: 'replace' | 'insert'; text: string; n: number };

/** Apply a replace/insert command to an open editor. */
export function applyCommand(view: EditorView, cmd: EditorCommand) {
  if (cmd.mode === 'replace') {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: cmd.text },
      selection: EditorSelection.cursor(cmd.text.length),
    });
  } else {
    view.dispatch(view.state.replaceSelection(cmd.text));
  }
  view.focus();
}

class ChipWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: ChipWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className =
      'lx-chip mx-px rounded border border-violet-300 bg-violet-50 px-1 font-mono text-[12px] text-violet-800 dark:border-violet-700 dark:bg-violet-950/60 dark:text-violet-300';
    el.dataset.testid = 'placeholder-chip';
    el.textContent = this.text;
    return el;
  }
}

const chipMatcher = new MatchDecorator({
  regexp: tokenRegExp(),
  decoration: (m) => Decoration.replace({ widget: new ChipWidget(m[0]) }),
});

/** Placeholders and HTML tags render as atomic chips (one cursor step, one delete). */
export const placeholderChips = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = chipMatcher.createDeco(view);
    }
    update(u: ViewUpdate) {
      this.decorations = chipMatcher.updateDeco(u, this.decorations);
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (plugin) =>
      EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
  },
);

const theme = EditorView.theme({
  '&': { fontSize: '14px', backgroundColor: 'var(--lx-surface)', color: 'var(--lx-ink)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--lx-ink)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--lx-accent-soft)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': {
    padding: '4px 6px',
    lineHeight: '1.5',
    fontFamily: 'inherit',
    caretColor: 'var(--lx-ink)',
  },
  // Auto-grow up to 12 lines, then scroll.
  '.cm-scroller': { maxHeight: 'calc(12 * 1.5em + 8px)', overflow: 'auto', fontFamily: 'inherit' },
});

/** Insert source placeholder n at the selection (Alt+Shift+n). */
export function insertSourcePlaceholder(view: EditorView, source: string | undefined, n: number) {
  const token = sourcePlaceholder(source, n);
  if (!token) return false;
  view.dispatch(view.state.replaceSelection(token));
  return true;
}

/**
 * The cell editor (ED-4): CodeMirror 6, loaded lazily for the active
 * language row only. Enter saves, Shift+Enter inserts a newline, Escape
 * cancels; blur saves.
 */
export default function CmEditor({
  initial,
  label,
  source,
  onChange,
  onFinish,
  onAssist,
  onAi,
  command,
}: CellEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, onFinish, source, onAssist, onAi });
  cb.current = { onChange, onFinish, source, onAssist, onAi };

  useEffect(() => {
    let done = false;
    const finish = (view: EditorView, how: FinishHow) => {
      if (done) return true;
      done = true;
      cb.current.onFinish(view.state.doc.toString(), how);
      return true;
    };
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial,
        selection: EditorSelection.cursor(initial.length),
        extensions: [
          Prec.highest(
            keymap.of([
              { key: 'Enter', run: (v) => finish(v, 'enter') },
              { key: 'Alt-Enter', run: (v) => finish(v, 'draft') },
              { key: 'Shift-Enter', run: insertNewline },
              { key: 'Escape', run: (v) => finish(v, 'cancel') },
            ]),
          ),
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (e, v) => {
                e.stopPropagation();
                const m = /^Digit([1-9])$/.exec(e.code);
                if (m && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey) {
                  e.preventDefault();
                  insertSourcePlaceholder(v, cb.current.source, Number(m[1]));
                  return true;
                }
                if (
                  m &&
                  e.altKey &&
                  !e.shiftKey &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  cb.current.onAssist
                ) {
                  e.preventDefault();
                  cb.current.onAssist(Number(m[1]));
                  return true;
                }
                if (isAiCombo(e) && cb.current.onAi) {
                  e.preventDefault();
                  cb.current.onAi();
                  return true;
                }
                return false;
              },
              blur: (_e, v) => {
                finish(v, 'blur');
                return false;
              },
            }),
          ),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          placeholderChips,
          theme,
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cb.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.dom.dataset.testid = 'cm-editor';
    view.focus();
    viewRef.current = view;
    return () => {
      done = true;
      viewRef.current = null;
      view.destroy();
    };
    // The editor owns its document after mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply each new command once (the mount applied none: `initial` has it).
  const applied = useRef(command?.n ?? 0);
  useEffect(() => {
    if (!command || command.n === applied.current || !viewRef.current) return;
    applied.current = command.n;
    applyCommand(viewRef.current, command);
  }, [command]);

  return (
    <div
      ref={host}
      data-testid="row-editor"
      className="rounded border border-sky-400 focus-within:ring-1 focus-within:ring-lx-accent dark:border-sky-500 dark:focus-within:ring-lx-accent"
    />
  );
}
