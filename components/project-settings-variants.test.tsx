// @vitest-environment jsdom
/** UI-10: Content variants moved out of Project Settings into the Variants project tab. */
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error('REDIRECT:' + url);
  }),
}));
vi.mock('next/navigation', () => ({
  redirect,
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
vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn() }));

import { ProjectSettingsView } from './project-settings-view';
import ProjectSettingsPage from '@/app/projects/[projectId]/settings/page';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Project Settings without Content variants (UI-10)', () => {
  it('no longer lists a Content variants section', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })),
    );
    render(
      <ProjectSettingsView
        projectId="p1"
        projectName="Demo"
        referenceLng="en"
        languageCount={1}
        canManageProject
      />,
    );
    expect(screen.queryByTestId('content-variants-panel')).toBeNull();
    expect(screen.queryByText('settingsNav.contentVariants')).toBeNull();
    expect(document.querySelector('[href*="section=variants"]')).toBeNull();
  });

  it.each(['variants', 'content-variants'])(
    'redirects ?section=%s to the Variants tab',
    async (section) => {
      await expect(
        ProjectSettingsPage({
          params: Promise.resolve({ projectId: 'p1' }),
          searchParams: Promise.resolve({ section }),
        }),
      ).rejects.toThrow('REDIRECT:/projects/p1/variants');
    },
  );
});
