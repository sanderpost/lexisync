// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  usePathname: () => '/projects/p1/settings',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => (opts?.defaultValue ? opts.defaultValue : key),
  }),
}));

import { ProjectSettingsView } from './project-settings-view';
import { ProjectRestorePanel } from './project-restore-panel';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = {
  projectId: 'p1',
  projectName: 'Demo',
  referenceLng: 'en',
  languageCount: 1,
  languages: [{ code: 'en', name: 'English', isSource: true }],
};

describe('project backup in Project Settings', () => {
  it('shows the Download backup card to project managers', async () => {
    render(<ProjectSettingsView {...props} canManageProject initialSection="backup" />);
    await act(async () => {});
    expect(screen.getByTestId('project-backup-download')).toBeTruthy();
  });

  it('hides it without project.manage', async () => {
    render(<ProjectSettingsView {...props} initialSection="backup" />);
    await act(async () => {});
    expect(screen.queryByTestId('project-backup-download')).toBeNull();
  });
});

describe('restore panel card', () => {
  it('renders as a card with styled file and name inputs', () => {
    render(<ProjectRestorePanel />);
    const file = screen.getByTestId('project-restore-file');
    expect(file.className).toContain('file:rounded-lg');
    expect(screen.getByTestId('project-restore-name').className).toContain('rounded-lg');
    expect(file.closest('section')?.className).toContain('rounded-xl');
  });
});
