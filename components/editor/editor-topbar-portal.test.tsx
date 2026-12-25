// @vitest-environment jsdom
/** UX-03: inside the shared layout the editor top bar only portals its actions. */
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const navState = vi.hoisted(() => ({ path: '/projects/p1/translations' }));
vi.mock('next/navigation', () => ({ usePathname: () => navState.path }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { EditorTopBar } from './editor-topbar';
import { ProjectLayoutChrome } from '@/components/project-layout-chrome';

afterEach(cleanup);

const props = {
  projectId: 'p1',
  onAddKey: () => {},
  onPublish: () => {},
  publishing: false,
  panelCollapsed: false,
  onTogglePanel: () => {},
};

describe('EditorTopBar in the shared project layout (UX-03)', () => {
  it('portals its actions into the layout tab bar and renders no second tab bar', async () => {
    render(
      <ProjectLayoutChrome projectId="p1">
        <EditorTopBar {...props} />
      </ProjectLayoutChrome>,
    );
    expect(await screen.findByTestId('editor-v2-publish')).toBeTruthy();
    expect(screen.getAllByTestId('project-tabs')).toHaveLength(1);
    const bar = screen.getByTestId('editor-topbar');
    expect(bar.contains(screen.getByTestId('editor-topbar-actions'))).toBe(true);
    expect(screen.getByTestId('project-tab-link-translations').getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('renders its own tab bar when used outside the layout', () => {
    render(<EditorTopBar {...props} />);
    expect(screen.getByTestId('editor-topbar')).toBeTruthy();
    expect(screen.getByTestId('editor-v2-publish')).toBeTruthy();
  });
});
