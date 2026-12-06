// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  isAiCombo,
  RESERVED,
  SHORTCUTS,
  findShortcut,
  formatCombo,
  isSingleKey,
  isTypingTarget,
  matchCombo,
  parseCombo,
  reservedViolations,
  searchShortcuts,
  type KeyEventLike,
} from './shortcuts';
import { shortcutGroupLabel, shortcutLabel, spaceKeyName } from './i18n/format';
import { makeT } from './test/i18n';

const nl = makeT('nl');
const en = makeT('en');
const textFor = (t: typeof nl) => ({
  label: (d: { id: Parameters<typeof shortcutLabel>[1] }) => shortcutLabel(t, d.id),
  group: (g: Parameters<typeof shortcutGroupLabel>[1]) => shortcutGroupLabel(t, g),
});
const names = textFor(nl);

const ev = (key: string, m: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...m,
});
const opts = { singleKeys: true, typing: false };

describe('shortcut registry', () => {
  it('uses no browser-reserved combo (deny-list)', () => {
    expect(reservedViolations()).toEqual([]);
    expect(RESERVED).toEqual(
      expect.arrayContaining([
        'Mod+T',
        'Mod+W',
        'Mod+N',
        'Tab',
        'Mod+1',
        'Mod+9',
        'Mod+L',
        'Mod+R',
      ]),
    );
    // The checker itself catches a violation.
    expect(
      reservedViolations([
        {
          id: 'help.open',
          keys: ['Mod+t', 'Mod+5'],
          mode: 'global',
          group: 'general',
        },
      ]),
    ).toEqual(['help.open: Mod+t', 'help.open: Mod+5']);
  });

  it('ids are unique and keys are not shared within a mode', () => {
    expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length);
    for (const mode of ['grid', 'edit', 'global'] as const) {
      const keys = SHORTCUTS.filter((s) => s.mode === mode).flatMap((s) => s.keys);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('parses combos and recognises single keys', () => {
    expect(parseCombo('Alt+Shift+Digit1-9')).toEqual({
      mod: false,
      alt: true,
      shift: true,
      key: 'Digit1-9',
    });
    expect(isSingleKey('?')).toBe(true);
    expect(isSingleKey('Mod+B')).toBe(false);
    expect(isSingleKey('Enter')).toBe(false);
    expect(isSingleKey('Space')).toBe(true);
  });

  it('Space matches the space bar with the right Shift state (ED-11)', () => {
    expect(matchCombo(ev(' '), 'Space')).toBe(true);
    expect(matchCombo(ev(' ', { shiftKey: true }), 'Space')).toBe(false);
    expect(matchCombo(ev('a'), 'Space')).toBe(false);
    expect(formatCombo('Space', false)).toBe('Space');
  });

  it('matches events: Mod is Cmd or Ctrl; Alt and Shift must agree', () => {
    expect(matchCombo(ev('b', { metaKey: true }), 'Mod+B')).toBe(true);
    expect(matchCombo(ev('b', { ctrlKey: true }), 'Mod+B')).toBe(true);
    expect(matchCombo(ev('b'), 'Mod+B')).toBe(false);
    expect(matchCombo(ev('ArrowDown', { altKey: true }), 'Alt+ArrowDown')).toBe(true);
    expect(matchCombo(ev('ArrowDown', { altKey: true, shiftKey: true }), 'Alt+ArrowDown')).toBe(
      false,
    );
    expect(matchCombo(ev('?', { shiftKey: true }), '?')).toBe(true);
    expect(
      matchCombo(ev('!', { altKey: true, shiftKey: true, code: 'Digit1' }), 'Alt+Shift+Digit1-9'),
    ).toBe(true);
    expect(matchCombo(ev('1', { altKey: true, code: 'Digit1' }), 'Alt+Shift+Digit1-9')).toBe(false);
    expect(matchCombo(ev('x', { altKey: true }), 'Alt+Shift+Digit1-9')).toBe(false);
    expect(matchCombo(ev('e'), 'Shift+E')).toBe(false);
    expect(matchCombo(ev('E', { shiftKey: true }), 'Shift+E')).toBe(true);
    // ED-6: a letter combo needs the same Shift state (N vs Shift+N).
    expect(matchCombo(ev('N', { shiftKey: true }), 'N')).toBe(false);
    expect(matchCombo(ev('n'), 'N')).toBe(true);
    expect(matchCombo(ev('[', { shiftKey: false }), '[')).toBe(true);
  });

  it('finds the shortcut for a mode; single keys respect the setting and typing', () => {
    expect(findShortcut(ev('ArrowDown', { altKey: true }), 'grid', opts)?.id).toBe(
      'nav.sameLangNext',
    );
    expect(findShortcut(ev(']'), 'grid', opts)?.id).toBe('nav.nextKey');
    expect(findShortcut(ev('ArrowUp', { metaKey: true }), 'grid', opts)?.id).toBe('nav.prevKey');
    expect(findShortcut(ev('?', { shiftKey: true }), 'global', opts)?.id).toBe('help.open');
    expect(findShortcut(ev('?'), 'global', { singleKeys: false, typing: false })).toBeNull();
    expect(findShortcut(ev('?'), 'global', { singleKeys: true, typing: true })).toBeNull();
    expect(findShortcut(ev('Enter', { altKey: true }), 'edit', opts)?.id).toBe('edit.saveDraft');
    expect(findShortcut(ev('k', { metaKey: true }), 'global', opts)).toBeNull(); // palette is external
    expect(findShortcut(ev('q'), 'grid', opts)).toBeNull();
  });

  it('formats combos per platform', () => {
    expect(formatCombo('Mod+B', true)).toBe('⌘B');
    expect(formatCombo('Mod+B', false)).toBe('Ctrl+B');
    expect(formatCombo('Alt+Shift+Digit1-9', false)).toBe('Alt+Shift+1…9');
    expect(formatCombo('Alt+ArrowDown', true)).toBe('⌥↓');
    expect(formatCombo('Escape', false)).toBe('Esc');
    expect(formatCombo('ArrowLeft', false)).toBe('←');
    expect(formatCombo('ArrowRight', false)).toBe('→');
    expect(formatCombo('Shift+Enter', true)).toBe('⇧Enter');
    expect(formatCombo('Space', false)).toBe('Space');
    expect(formatCombo('Space', false, spaceKeyName(nl))).toBe('Spatie');
    expect(formatCombo('Space', false, spaceKeyName(en))).toBe('Space');
  });

  it('searches by label, group, id or key', () => {
    expect(searchShortcuts('', names)).toBe(SHORTCUTS);
    expect(searchShortcuts('concept', names).map((s) => s.id)).toEqual(['edit.saveDraft']);
    expect(searchShortcuts('weergave', names).length).toBeGreaterThan(2);
    expect(searchShortcuts('help.', names).map((s) => s.id)).toEqual(['help.open']);
    expect(searchShortcuts('f2', names).map((s) => s.id)).toEqual(['edit.start']);
    // English: label and group names come from the English copy.
    const names_en = textFor(en);
    expect(searchShortcuts('draft', names_en).map((s) => s.id)).toEqual(['edit.saveDraft']);
    expect(searchShortcuts('view', names_en).length).toBeGreaterThan(2);
    expect(searchShortcuts('concept', names_en)).toEqual([]);
  });

  it('detects typing targets', () => {
    const input = document.createElement('input');
    const div = document.createElement('div');
    const ce = document.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    ce.appendChild(inner);
    document.body.append(input, div, ce);
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(div)).toBe(false);
    expect(isTypingTarget(inner)).toBe(true);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('isAiCombo (ED-10)', () => {
  const k = (
    o: Partial<{
      key: string;
      metaKey: boolean;
      ctrlKey: boolean;
      altKey: boolean;
      shiftKey: boolean;
    }>,
  ) => ({
    key: 'g',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...o,
  });
  it('Cmd/Ctrl+G only', () => {
    expect(isAiCombo(k({ metaKey: true }))).toBe(true);
    expect(isAiCombo(k({ ctrlKey: true, key: 'G' }))).toBe(true);
    expect(isAiCombo(k({}))).toBe(false);
    expect(isAiCombo(k({ metaKey: true, shiftKey: true }))).toBe(false);
    expect(isAiCombo(k({ metaKey: true, altKey: true }))).toBe(false);
    expect(isAiCombo(k({ metaKey: true, key: 'h' }))).toBe(false);
  });
});

describe('Alt+N add key (ED-21)', () => {
  const ev = (o: Partial<KeyEventLikeT>) => ({
    key: 'n',
    code: 'KeyN',
    metaKey: false,
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    ...o,
  });
  type KeyEventLikeT = Parameters<typeof findShortcut>[0];
  it('matches on the key code (macOS dead key) but never while typing', () => {
    const opts = { singleKeys: true, typing: false };
    expect(findShortcut(ev({}), 'global', opts)?.id).toBe('key.add');
    expect(findShortcut(ev({ key: 'Dead' }), 'global', opts)?.id).toBe('key.add');
    expect(findShortcut(ev({ key: 'Dead', code: 'KeyM' }), 'global', opts)).toBeNull();
    expect(findShortcut(ev({}), 'global', { singleKeys: true, typing: true })).toBeNull();
    expect(findShortcut(ev({ ctrlKey: true }), 'global', opts)).toBeNull();
    expect(reservedViolations()).toEqual([]);
  });
});
