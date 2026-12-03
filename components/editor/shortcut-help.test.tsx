// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHORTCUTS } from '@/lib/editor-v2/shortcuts';
import { ShortcutHelp, isMacPlatform } from './shortcut-help';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ShortcutHelp', () => {
  it('lists exactly the registry entries (snapshot)', () => {
    render(<ShortcutHelp onClose={() => {}} singleKeys />);
    const rows = screen.getAllByTestId('shortcut-help-row');
    expect(rows.map((r) => r.dataset.id)).toEqual(
      ['Navigatie', 'Bewerken', 'Weergave', 'Algemeen'].flatMap((g) =>
        SHORTCUTS.filter((s) => s.group === g).map((s) => s.id),
      ),
    );
    expect(
      rows.map((r) => [...r.children].map((c) => c.textContent).join(' | ')),
    ).toMatchSnapshot();
    expect(document.activeElement).toBe(screen.getByTestId('shortcut-help-search'));
  });

  it('searches, shows an empty state, dims single keys when off, and closes', () => {
    const onClose = vi.fn();
    render(<ShortcutHelp onClose={onClose} singleKeys={false} />);
    expect(screen.getByText('Enkele-lettertoetsen staan uit (Weergave).')).toBeTruthy();
    const help = screen
      .getAllByTestId('shortcut-help-row')
      .find((r) => r.dataset.id === 'help.open')!;
    expect(help.className).toContain('opacity-50');
    fireEvent.change(screen.getByTestId('shortcut-help-search'), { target: { value: 'concept' } });
    expect(screen.getAllByTestId('shortcut-help-row').map((r) => r.dataset.id)).toEqual([
      'edit.saveDraft',
    ]);
    fireEvent.change(screen.getByTestId('shortcut-help-search'), { target: { value: 'zzz' } });
    expect(screen.getByText('Geen sneltoetsen gevonden.')).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('shortcut-help-search'), { key: 'a' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Sluiten'));
    fireEvent.click(screen.getByTestId('shortcut-help'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('uses Mac symbols on macOS', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    expect(isMacPlatform()).toBe(true);
    render(<ShortcutHelp onClose={() => {}} singleKeys />);
    expect(screen.getAllByText('⌘B').length).toBe(1);
  });
});
