// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

const push = vi.fn();
let mockPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}));

import { CommandPalette } from './command-palette';
import { readRecentProjects, recordRecentProject } from '@/lib/recent-projects';

const MOCK_PROJECTS = {
  orgSlug: 'veiligwerk',
  orgName: 'VeiligWerk',
  projects: [
    { id: 'p1', name: 'My App', orgSlug: 'veiligwerk' },
    { id: 'p2', name: 'Marketing Site', orgSlug: 'veiligwerk' },
  ],
};

describe('CommandPalette (NAV-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/';
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(MOCK_PROJECTS), { status: 200 })),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders a compact trigger and opens via click, Cmd+K, and / outside inputs', async () => {
    const { container } = render(<CommandPalette orgSlug="veiligwerk" />);
    const trigger = screen.getByTestId('command-palette-trigger');
    expect(trigger).toBeTruthy();
    expect(screen.queryByTestId('command-palette-overlay')).toBeNull();

    // Open with /
    fireEvent.keyDown(window, { key: '/' });
    const overlay = await screen.findByTestId('command-palette-overlay');
    // Portaled to document.body, NOT inside the trigger container (zero layout shift)
    expect(overlay.parentElement).toBe(document.body);
    expect(container.contains(overlay)).toBe(false);
    // Trigger remains mounted while modal is open
    expect(screen.getByTestId('command-palette-trigger')).toBeTruthy();

    // Close with Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('command-palette-overlay')).toBeNull();

    // Open with Cmd+K and close with backdrop click
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const overlay2 = await screen.findByTestId('command-palette-overlay');
    fireEvent.click(screen.getByTestId('command-palette-dialog'));
    expect(screen.getByTestId('command-palette-overlay')).toBeTruthy();
    fireEvent.click(overlay2);
    expect(screen.queryByTestId('command-palette-overlay')).toBeNull();
  });

  it('ignores / shortcut when focus is inside an input, textarea, or contenteditable', () => {
    render(
      <div>
        <CommandPalette orgSlug="veiligwerk" />
        <input data-testid="other-input" />
        <textarea data-testid="other-textarea" />
        <div data-testid="other-ce" contentEditable />
      </div>,
    );

    fireEvent.keyDown(screen.getByTestId('other-input'), { key: '/' });
    fireEvent.keyDown(screen.getByTestId('other-textarea'), { key: '/' });
    fireEvent.keyDown(screen.getByTestId('other-ce'), { key: '/' });
    expect(screen.queryByTestId('command-palette-overlay')).toBeNull();
  });

  it('displays searchable {org-slug}/{project-name} list and persists recent projects', async () => {
    render(<CommandPalette orgSlug="veiligwerk" />);
    fireEvent.click(screen.getByTestId('command-palette-trigger'));

    const projectBtn = await screen.findByTestId('palette-item-project:p1');
    expect(projectBtn.textContent).toContain('veiligwerk/My App');
    expect(projectBtn.textContent).toContain('Jump to');

    // Filter by org-slug/project-name
    const input = screen.getByTestId('command-palette-input');
    fireEvent.change(input, { target: { value: 'veiligwerk/marketing' } });
    expect(screen.queryByTestId('palette-item-project:p1')).toBeNull();
    expect(screen.getByTestId('palette-item-project:p2')).toBeTruthy();

    // Press Enter to jump to Marketing Site
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/projects/p2');
    expect(screen.queryByTestId('command-palette-overlay')).toBeNull();

    // Recorded in localStorage recent projects
    const recent = readRecentProjects();
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({ id: 'p2', name: 'Marketing Site', orgSlug: 'veiligwerk' });
  });

  it('shows Recent section from localStorage and supports ArrowDown/ArrowUp navigation', async () => {
    recordRecentProject({ id: 'p1', name: 'My App', orgSlug: 'veiligwerk' }, 1000);
    render(<CommandPalette orgSlug="veiligwerk" isPlatformAdmin />);
    fireEvent.click(screen.getByTestId('command-palette-trigger'));

    await waitFor(() => {
      expect(screen.getByTestId('palette-item-recent:p1')).toBeTruthy();
    });
    // Admin link shown for platform admins
    expect(screen.getByTestId('palette-item-nav:admin')).toBeTruthy();

    const input = screen.getByTestId('command-palette-input');
    expect(screen.getByTestId('palette-item-recent:p1').getAttribute('data-active')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByTestId('palette-item-project:p2').getAttribute('data-active')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(screen.getByTestId('palette-item-recent:p1').getAttribute('data-active')).toBe('true');
  });

  it('hides Admin navigation item for non-platform admins', async () => {
    render(<CommandPalette orgSlug="veiligwerk" isPlatformAdmin={false} />);
    fireEvent.click(screen.getByTestId('command-palette-trigger'));
    await screen.findByTestId('command-palette-input');
    expect(screen.queryByTestId('palette-item-nav:admin')).toBeNull();
  });
});
