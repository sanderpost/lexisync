// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
import { PROJECT_TAB_BAR_CLASS, PROJECT_TAB_BAR_NAV_CLASS, ProjectTabHeader } from './project-tabs';

afterEach(cleanup);

describe('UI-08 project tab bar layout', () => {
  it('uses identical container and nav classes on Translations and every other project tab', () => {
    render(
      <EditorTopBar
        projectId="p1"
        onAddKey={() => {}}
        onPublish={() => {}}
        publishing={false}
        panelCollapsed={false}
        onTogglePanel={() => {}}
      />,
    );
    const editorClass = screen.getByTestId('editor-topbar').className;
    const editorNavClass = screen.getByTestId('editor-topbar-nav').className;
    cleanup();
    expect(editorClass).toBe(PROJECT_TAB_BAR_CLASS);
    expect(editorNavClass).toBe(PROJECT_TAB_BAR_NAV_CLASS);
    for (const tab of ['quality', 'intelligence', 'releases', 'cdn', 'settings'] as const) {
      render(<ProjectTabHeader projectId="p1" active={tab} />);
      expect(screen.getByTestId('project-tab-header').className).toBe(editorClass);
      expect(screen.getByTestId('project-tab-header-nav').className).toBe(editorNavClass);
      cleanup();
    }
  });

  it('pins height, padding and border of the shared bar', () => {
    const classes = PROJECT_TAB_BAR_CLASS.split(' ');
    for (const c of [
      'h-10',
      'px-3',
      'sm:px-4',
      'border-b',
      'border-lx-line',
      'gap-2',
      'shrink-0',
    ]) {
      expect(classes).toContain(c);
    }
    expect(PROJECT_TAB_BAR_CLASS).not.toMatch(/lx-[a-z-]+\/\d/);
  });
});
