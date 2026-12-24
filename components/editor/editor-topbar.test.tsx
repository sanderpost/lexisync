// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { EditorTopBar } from './editor-topbar';

afterEach(cleanup);

function renderBar() {
  return render(
    <EditorTopBar
      projectId="p1"
      projectName="A very long project name that should never push actions off screen"
      onAddKey={() => {}}
      onPublish={() => {}}
      publishing={false}
      publishCounts={{ published: 3, draft: 2 }}
      panelCollapsed={false}
      onTogglePanel={() => {}}
    />,
  );
}

describe('EditorTopBar layout (UI-06 / NAV-03)', () => {
  it('renders project tabs without redundant breadcrumb while actions never shrink', () => {
    renderBar();
    expect(screen.queryByTestId('editor-project-name')).toBeNull();
    expect(screen.getByTestId('editor-topbar').className).toMatch(/\bmin-w-0\b/);
    const nav = screen.getByTestId('editor-topbar-nav');
    expect(nav.className).toMatch(/\bmin-w-0\b/);
    expect(nav.className).toMatch(/\bflex-1\b/);
    expect(within(nav).getAllByRole('link')).toHaveLength(7);
    expect(screen.getByTestId('project-tab-link-translations').getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByTestId('project-tab-link-settings').getAttribute('href')).toBe(
      '/projects/p1/settings',
    );
    expect(screen.getByTestId('editor-topbar-actions').className).toMatch(/\bshrink-0\b/);
    expect(screen.getByTestId('editor-topbar-actions').className).toMatch(/\bwhitespace-nowrap\b/);
    for (const id of [
      'editor-add-key',
      'editor-v2-publish',
      'editor-v2-publish-approved',
      'toggle-panel',
    ]) {
      const el = screen.getByTestId(id);
      expect(el.className).toMatch(/\bshrink-0\b/);
      expect(el.className).toMatch(/\bwhitespace-nowrap\b/);
    }
  });

  it('hides the verbose publish counts below 2xl and keeps them as Publish tooltip', () => {
    renderBar();
    const counts = screen.getByTestId('publish-counts');
    expect(counts.className).toMatch(/\bhidden\b/);
    expect(counts.className).toMatch(/\b2xl:inline\b/);
    expect(screen.getByTestId('editor-v2-publish').getAttribute('title')).toBe(counts.textContent);
  });
});
