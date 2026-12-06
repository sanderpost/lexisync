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
  | 'review.reopen'
  | 'view.toggleSidebar'
  | 'view.togglePanel'
  | 'view.settings'
  | 'view.presetSourcePlusOne'
  | 'search.focus'
  | 'key.add'
  | 'help.open'
  | 'palette.open';

export type ShortcutDef = {
  id: ShortcutId;
  keys: string[];
  mode: ShortcutMode;
  group: 'Navigatie' | 'Bewerken' | 'Weergave' | 'Algemeen';
  label: string;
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
    group: 'Navigatie',
    label: 'Volgende taalrij',
  },
  { id: 'nav.up', keys: ['ArrowUp'], mode: 'grid', group: 'Navigatie', label: 'Vorige taalrij' },
  {
    id: 'nav.sameLangNext',
    keys: ['Alt+ArrowDown'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Zelfde taal, volgende key',
  },
  {
    id: 'nav.sameLangPrev',
    keys: ['Alt+ArrowUp'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Zelfde taal, vorige key',
  },
  {
    id: 'nav.nextKey',
    keys: ['Mod+ArrowDown', ']'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Volgende key',
  },
  {
    id: 'nav.prevKey',
    keys: ['Mod+ArrowUp', '['],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Vorige key',
  },
  {
    id: 'nav.pageDown',
    keys: ['PageDown'],
    mode: 'grid',
    group: 'Navigatie',
    label: '10 rijen omlaag',
  },
  {
    id: 'nav.pageUp',
    keys: ['PageUp'],
    mode: 'grid',
    group: 'Navigatie',
    label: '10 rijen omhoog',
  },
  { id: 'nav.first', keys: ['Mod+Home'], mode: 'grid', group: 'Navigatie', label: 'Eerste rij' },
  {
    id: 'nav.last',
    keys: ['Mod+End'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Laatste geladen rij',
  },
  {
    id: 'nav.nextAttention',
    keys: ['N'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Volgende die aandacht nodig heeft (actieve taal)',
  },
  {
    id: 'nav.prevAttention',
    keys: ['P', 'Shift+N'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Vorige die aandacht nodig heeft (actieve taal)',
  },
  {
    id: 'group.collapse',
    keys: ['ArrowLeft'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Namespace inklappen (op een groepsrij)',
  },
  {
    id: 'group.expand',
    keys: ['ArrowRight'],
    mode: 'grid',
    group: 'Navigatie',
    label: 'Namespace uitklappen (op een groepsrij)',
  },
  // Editing
  {
    id: 'edit.start',
    keys: ['Enter', 'F2'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Rij bewerken',
  },
  {
    id: 'edit.save',
    keys: ['Enter'],
    mode: 'edit',
    group: 'Bewerken',
    label: 'Opslaan en verder (zie Weergave)',
  },
  {
    id: 'edit.saveDraft',
    keys: ['Alt+Enter'],
    mode: 'edit',
    group: 'Bewerken',
    label: 'Opslaan als concept',
  },
  {
    id: 'edit.newline',
    keys: ['Shift+Enter'],
    mode: 'edit',
    group: 'Bewerken',
    label: 'Nieuwe regel',
  },
  { id: 'edit.cancel', keys: ['Escape'], mode: 'edit', group: 'Bewerken', label: 'Annuleren' },
  {
    id: 'edit.insertPlaceholder',
    keys: ['Alt+Shift+Digit1-9'],
    mode: 'edit',
    group: 'Bewerken',
    label: 'Plaatshouder n uit de bron invoegen',
  },
  {
    id: 'meta.description',
    keys: ['E'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Omschrijving van de key bewerken',
    palette: true,
  },
  {
    id: 'assist.accept',
    keys: ['Alt+Digit1-9'],
    mode: 'grid',
    group: 'Bewerken',
    label:
      'Assist-voorstel n overnemen, of met de Context-tab open taal n kopiëren (ook tijdens bewerken; nog niet opgeslagen)',
  },
  {
    id: 'assist.ai',
    keys: ['A'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'AI-voorstel vragen voor deze vertaling (wordt niet opgeslagen)',
  },
  {
    id: 'select.toggle',
    keys: ['Space'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Taalrij selecteren of deselecteren',
  },
  {
    id: 'select.extendDown',
    keys: ['Shift+ArrowDown'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Selectie uitbreiden naar de volgende taalrij',
  },
  {
    id: 'select.extendUp',
    keys: ['Shift+ArrowUp'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Selectie uitbreiden naar de vorige taalrij',
  },
  {
    id: 'select.all',
    keys: ['Mod+A'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Alle zichtbare taalrijen van het filter selecteren',
  },
  {
    id: 'assist.aiEdit',
    keys: ['Mod+G'],
    mode: 'edit',
    group: 'Bewerken',
    label: 'AI-voorstel vragen tijdens bewerken',
  },
  {
    id: 'plural.next',
    keys: ['Alt+ArrowRight'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Volgende meervoudsvorm in deze taalrij',
  },
  {
    id: 'plural.prev',
    keys: ['Alt+ArrowLeft'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Vorige meervoudsvorm in deze taalrij',
  },
  {
    id: 'glossary.quickAdd',
    keys: ['Mod+Shift+G'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Geselecteerde brontekst als glossaryterm toevoegen',
  },
  {
    id: 'edit.undo',
    keys: ['Mod+Z'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Laatste opgeslagen wijziging ongedaan maken',
  },
  {
    id: 'review.approve',
    keys: ['R'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Goedkeuren (niet bij fouten)',
  },
  {
    id: 'review.reopen',
    keys: ['U'],
    mode: 'grid',
    group: 'Bewerken',
    label: 'Opnieuw openen voor review',
  },
  // View (global)
  {
    id: 'view.toggleSidebar',
    keys: ['Mod+B'],
    mode: 'global',
    group: 'Weergave',
    label: 'Zijbalk tonen of verbergen',
    palette: true,
  },
  {
    id: 'view.togglePanel',
    keys: ['Mod+.'],
    mode: 'global',
    group: 'Weergave',
    label: 'Rechterpaneel tonen of verbergen',
    palette: true,
  },
  {
    id: 'view.settings',
    keys: ['Mod+,'],
    mode: 'global',
    group: 'Weergave',
    label: 'Weergave-instellingen',
    palette: true,
  },
  {
    id: 'view.presetSourcePlusOne',
    keys: ['1'],
    mode: 'global',
    group: 'Weergave',
    label: 'Alleen bron + een doeltaal',
    palette: true,
  },
  // General
  {
    id: 'search.focus',
    keys: ['/'],
    mode: 'global',
    group: 'Algemeen',
    label: 'Zoeken',
    palette: true,
  },
  {
    id: 'key.add',
    keys: ['Alt+N'],
    mode: 'global',
    group: 'Algemeen',
    label: 'Key toevoegen',
    palette: true,
    notWhileTyping: true,
  },
  {
    id: 'help.open',
    keys: ['?'],
    mode: 'global',
    group: 'Algemeen',
    label: 'Alle sneltoetsen',
    palette: true,
  },
  {
    id: 'palette.open',
    keys: ['Mod+K'],
    mode: 'global',
    group: 'Algemeen',
    label: 'Opdrachtenpalet',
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
export function formatCombo(combo: string, mac: boolean): string {
  const c = parseCombo(combo);
  const names: Record<string, string> = {
    ArrowDown: '↓',
    ArrowUp: '↑',
    ArrowLeft: '←',
    ArrowRight: '→',
    Escape: 'Esc',
    'Digit1-9': '1…9',
    Space: 'Spatie',
  };
  const key = names[c.key] ?? c.key;
  const mods = [
    c.mod && (mac ? '⌘' : 'Ctrl'),
    c.alt && (mac ? '⌥' : 'Alt'),
    c.shift && (mac ? '⇧' : 'Shift'),
  ].filter(Boolean) as string[];
  return mac ? [...mods, key].join('') : [...mods, key].join('+');
}

/** Help overlay search: label, group, id or a key name. */
export function searchShortcuts(query: string, defs: ShortcutDef[] = SHORTCUTS): ShortcutDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return defs;
  return defs.filter(
    (d) =>
      d.label.toLowerCase().includes(q) ||
      d.group.toLowerCase().includes(q) ||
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
