/**
 * Editor v2 shortcut registry (ED-3). One list drives the grid, the cell
 * editor, the global handler, the command palette and the help overlay.
 *
 * Combo syntax: modifiers joined with "+", then the key, e.g. "Mod+B",
 * "Alt+ArrowDown", "Alt+Shift+Digit1-9", "?". "Mod" is Cmd on macOS and
 * Ctrl elsewhere (both are accepted). A combo without Mod/Alt is a
 * single-key shortcut: it can be switched off (WCAG 2.1.4) and never fires
 * while typing.
 */

export type ShortcutMode = 'grid' | 'edit' | 'global';

export type ShortcutId =
  | 'nav.down'
  | 'nav.up'
  | 'nav.sameLangNext'
  | 'nav.sameLangPrev'
  | 'nav.nextKey'
  | 'nav.prevKey'
  | 'nav.pageDown'
  | 'nav.pageUp'
  | 'nav.first'
  | 'nav.last'
  | 'nav.nextAttention'
  | 'nav.prevAttention'
  | 'group.collapse'
  | 'group.expand'
  | 'edit.start'
  | 'edit.save'
  | 'edit.saveDraft'
  | 'edit.newline'
  | 'edit.cancel'
  | 'edit.insertPlaceholder'
  | 'meta.description'
  | 'edit.undo'
  | 'assist.accept'
  | 'assist.ai'
  | 'assist.aiEdit'
  | 'glossary.quickAdd'
  | 'plural.next'
  | 'plural.prev'
  | 'select.toggle'
  | 'select.extendDown'
  | 'select.extendUp'
  | 'select.all'
  | 'review.approve'
  | 'review.reject'
  | 'review.reopen'
  | 'view.toggleSidebar'
  | 'view.togglePanel'
  | 'view.settings'
  | 'view.presetSourcePlusOne'
  | 'search.focus'
  | 'key.add'
  | 'help.open'
  | 'palette.open';

export type ShortcutGroup = 'navigation' | 'editing' | 'view' | 'general';

export type ShortcutDef = {
  id: ShortcutId;
  keys: string[];
  mode: ShortcutMode;
  group: ShortcutGroup;
  /** Listed as a command in the Cmd/Ctrl+K palette. */
  palette?: boolean;
  /** Handled by a component outside the registry dispatch (documented only). */
  external?: boolean;
  /**
   * Not while typing in a text field: Alt+letter types characters on macOS
   * (Option+N is the ñ dead key), so ED-21's Alt+N only works outside inputs.
   */
  notWhileTyping?: boolean;
};

export const SHORTCUTS: ShortcutDef[] = [
  // Navigation (grid mode)
  {
    id: 'nav.down',
    keys: ['ArrowDown'],
    mode: 'grid',
    group: 'navigation',
  },
  { id: 'nav.up', keys: ['ArrowUp'], mode: 'grid', group: 'navigation' },
  {
    id: 'nav.sameLangNext',
    keys: ['Alt+ArrowDown'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.sameLangPrev',
    keys: ['Alt+ArrowUp'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.nextKey',
    keys: ['Mod+ArrowDown', ']'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.prevKey',
    keys: ['Mod+ArrowUp', '['],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.pageDown',
    keys: ['PageDown'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.pageUp',
    keys: ['PageUp'],
    mode: 'grid',
    group: 'navigation',
  },
  { id: 'nav.first', keys: ['Mod+Home'], mode: 'grid', group: 'navigation' },
  {
    id: 'nav.last',
    keys: ['Mod+End'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.nextAttention',
    keys: ['N'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'nav.prevAttention',
    keys: ['P', 'Shift+N'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'group.collapse',
    keys: ['ArrowLeft'],
    mode: 'grid',
    group: 'navigation',
  },
  {
    id: 'group.expand',
    keys: ['ArrowRight'],
    mode: 'grid',
    group: 'navigation',
  },
  // Editing
  {
    id: 'edit.start',
    keys: ['Enter', 'F2'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'edit.save',
    keys: ['Enter'],
    mode: 'edit',
    group: 'editing',
  },
  {
    id: 'edit.saveDraft',
    keys: ['Alt+Enter'],
    mode: 'edit',
    group: 'editing',
  },
  {
    id: 'edit.newline',
    keys: ['Shift+Enter'],
    mode: 'edit',
    group: 'editing',
  },
  { id: 'edit.cancel', keys: ['Escape'], mode: 'edit', group: 'editing' },
  {
    id: 'edit.insertPlaceholder',
    keys: ['Alt+Shift+Digit1-9'],
    mode: 'edit',
    group: 'editing',
  },
  {
    id: 'meta.description',
    keys: ['E'],
    mode: 'grid',
    group: 'editing',
    palette: true,
  },
  {
    id: 'assist.accept',
    keys: ['Alt+Digit1-9'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'assist.ai',
    keys: ['A'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'select.toggle',
    keys: ['Space'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'select.extendDown',
    keys: ['Shift+ArrowDown'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'select.extendUp',
    keys: ['Shift+ArrowUp'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'select.all',
    keys: ['Mod+A'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'assist.aiEdit',
    keys: ['Mod+G'],
    mode: 'edit',
    group: 'editing',
  },
  {
    id: 'plural.next',
    keys: ['Alt+ArrowRight'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'plural.prev',
    keys: ['Alt+ArrowLeft'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'glossary.quickAdd',
    keys: ['Mod+Shift+G'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'edit.undo',
    keys: ['Mod+Z'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'review.approve',
    keys: ['R'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'review.reject',
    keys: ['X'],
    mode: 'grid',
    group: 'editing',
  },
  {
    id: 'review.reopen',
    keys: ['U'],
    mode: 'grid',
    group: 'editing',
  },
  // View (global)
  {
    id: 'view.toggleSidebar',
    keys: ['Mod+B'],
    mode: 'global',
    group: 'view',
    palette: true,
  },
  {
    id: 'view.togglePanel',
    keys: ['Mod+.'],
    mode: 'global',
    group: 'view',
    palette: true,
  },
  {
    id: 'view.settings',
    keys: ['Mod+,'],
    mode: 'global',
    group: 'view',
    palette: true,
  },
  {
    id: 'view.presetSourcePlusOne',
    keys: ['1'],
    mode: 'global',
    group: 'view',
    palette: true,
  },
  // General
  {
    id: 'search.focus',
    keys: ['/'],
    mode: 'global',
    group: 'general',
    palette: true,
  },
  {
    id: 'key.add',
    keys: ['Alt+N'],
    mode: 'global',
    group: 'general',
    palette: true,
    notWhileTyping: true,
  },
  {
    id: 'help.open',
    keys: ['?'],
    mode: 'global',
    group: 'general',
    palette: true,
  },
  {
    id: 'palette.open',
    keys: ['Mod+K'],
    mode: 'global',
    group: 'general',
    external: true,
  },
];

/** Browser-reserved combos the editor must never take (spec ED-3). */
export const RESERVED = [
  'Mod+T',
  'Mod+W',
  'Mod+N',
  'Tab',
  'Shift+Tab',
  ...Array.from({ length: 9 }, (_, i) => `Mod+${i + 1}`),
  'Mod+L',
  'Mod+R',
];

export type Combo = { mod: boolean; alt: boolean; shift: boolean; key: string };

export function parseCombo(combo: string): Combo {
  // "Mod++" is not used; a trailing "+" key would be ambiguous.
  const parts = combo.split('+');
  const key = parts.pop()!;
  return {
    mod: parts.includes('Mod'),
    alt: parts.includes('Alt'),
    shift: parts.includes('Shift'),
    key,
  };
}

export function isSingleKey(combo: string): boolean {
  const c = parseCombo(combo);
  return !c.mod && !c.alt && (c.key.length === 1 || c.key === 'Space');
}

function normalize(combo: string): string {
  const c = parseCombo(combo);
  return [c.mod && 'Mod', c.alt && 'Alt', c.shift && 'Shift', c.key.toUpperCase()]
    .filter(Boolean)
    .join('+');
}

/** Combos in the registry that collide with a browser-reserved one. */
export function reservedViolations(defs: ShortcutDef[] = SHORTCUTS): string[] {
  const deny = new Set(RESERVED.map(normalize));
  return defs.flatMap((d) =>
    d.keys.filter((k) => deny.has(normalize(k))).map((k) => `${d.id}: ${k}`),
  );
}

export type KeyEventLike = {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

export function matchCombo(e: KeyEventLike, combo: string): boolean {
  const c = parseCombo(combo);
  const mod = e.metaKey || e.ctrlKey;
  if (mod !== c.mod || e.altKey !== c.alt) return false;
  if (c.key === 'Space') return !!e.shiftKey === c.shift && e.key === ' ';
  if (c.key === 'Digit1-9') return !!e.shiftKey === c.shift && /^Digit[1-9]$/.test(e.code ?? '');
  // Letters: Shift must match ("N" vs "Shift+N"). Other printable characters
  // imply Shift themselves ("?", "[").
  if (c.key.length === 1) {
    if (/^[a-z]$/i.test(c.key) ? !!e.shiftKey !== c.shift : c.shift && !e.shiftKey) return false;
    // Alt+letter: macOS reports the composed character (Option+N → dead
    // key), so letters with Alt also match on the physical key code.
    if (c.alt && /^[a-z]$/i.test(c.key) && e.code === `Key${c.key.toUpperCase()}`) return true;
    return e.key.toLowerCase() === c.key.toLowerCase();
  }
  return e.shiftKey === c.shift && e.key === c.key;
}

/**
 * The shortcut an event triggers in a mode, or null. Single-key shortcuts
 * are skipped when switched off or while typing.
 */
export function findShortcut(
  e: KeyEventLike,
  mode: ShortcutMode,
  opts: { singleKeys: boolean; typing: boolean },
  defs: ShortcutDef[] = SHORTCUTS,
): ShortcutDef | null {
  for (const d of defs) {
    if (d.mode !== mode || d.external || (d.notWhileTyping && opts.typing)) continue;
    for (const k of d.keys) {
      if (isSingleKey(k) && (!opts.singleKeys || opts.typing)) continue;
      if (matchCombo(e, k)) return d;
    }
  }
  return null;
}

/** Human-readable combo for the help overlay and the palette. */
/** `spaceName`: how the Space key is called in the UI language (default "Space"). */
export function formatCombo(combo: string, mac: boolean, spaceName = 'Space'): string {
  const c = parseCombo(combo);
  const names: Record<string, string> = {
    ArrowDown: '↓',
    ArrowUp: '↑',
    ArrowLeft: '←',
    ArrowRight: '→',
    Escape: 'Esc',
    'Digit1-9': '1…9',
    Space: spaceName,
  };
  const key = names[c.key] ?? c.key;
  const mods = [
    c.mod && (mac ? '⌘' : 'Ctrl'),
    c.alt && (mac ? '⌥' : 'Alt'),
    c.shift && (mac ? '⇧' : 'Shift'),
  ].filter(Boolean) as string[];
  return mac ? [...mods, key].join('') : [...mods, key].join('+');
}

/**
 * Help overlay search: label, group, id or a key name. `text` gives the label
 * and group name in the UI language.
 */
export function searchShortcuts(
  query: string,
  text: { label: (d: ShortcutDef) => string; group: (g: ShortcutGroup) => string },
  defs: ShortcutDef[] = SHORTCUTS,
): ShortcutDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return defs;
  return defs.filter(
    (d) =>
      text.label(d).toLowerCase().includes(q) ||
      text.group(d.group).toLowerCase().includes(q) ||
      d.id.toLowerCase().includes(q) ||
      d.keys.some((k) => k.toLowerCase().includes(q)),
  );
}

/** Inputs, textareas, selects and contenteditable (CodeMirror) count as typing. */
export function isTypingTarget(el: unknown): boolean {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.closest('[contenteditable="true"]')) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/** ED-10: Mod+G (Cmd or Ctrl) without Shift/Alt, checked inside the editors. */
export function isAiCombo(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  return e.key.toLowerCase() === 'g' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
}
