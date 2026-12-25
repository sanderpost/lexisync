import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { redirect, loadProjectPage, projectLanguageCodes } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  loadProjectPage: vi.fn(async (projectId: string, returnTo: string) => ({
    userId: 'u1',
    project: { id: projectId, name: 'My App' },
    shell: { orgName: 'Acme', userName: 'Sander', isPlatformAdmin: false, returnTo },
  })),
  projectLanguageCodes: vi.fn(async () => ['en', 'nl']),
}));
vi.mock('next/navigation', () => ({ redirect }));

vi.mock('./load-project', () => ({
  loadProjectPage,
  projectLanguageCodes,
}));
vi.mock('@/components/dashboard-shell', () => ({ DashboardShell: () => null }));
vi.mock('@/lib/project-overview', () => ({
  loadProjectOverview: vi.fn(async (projectId: string) => ({
    projectId,
    projectName: 'App',
  })),
}));
vi.mock('@/components/project-overview-dashboard', () => ({
  ProjectOverviewDashboard: (p: any) =>
    React.createElement('div', {
      'data-testid': 'overview',
      'data-project': p.initialData.projectId,
    }),
}));
vi.mock('@/components/editor/editor-shell', () => ({ EditorShell: () => null }));
vi.mock('@/components/editor/project-tab-view', () => ({ ProjectTabView: () => null }));

import ProjectPage from './page';
import QualityPage from './quality/page';
import IntelligencePage from './intelligence/page';
import ReleasesPage from './releases/page';
import CdnPage from './cdn/page';
import VariantsPage from './variants/page';
import { EditorShell } from '@/components/editor/editor-shell';
import { ProjectOverviewDashboard } from '@/components/project-overview-dashboard';
import TranslationsPage from './translations/page';
import { ProjectTabView } from '@/components/editor/project-tab-view';

const params = Promise.resolve({ projectId: 'p1' });
// The page element is <DashboardShell>{child}</DashboardShell>.
const child = (el: any) => {
  const c = el.props.children;
  return c.type === 'div' ? c.props.children : c;
};

beforeEach(() => vi.clearAllMocks());

describe('project routes (ED-22)', () => {
  it('redirects old ?view= URLs to the section routes', async () => {
    await expect(
      ProjectPage({ params, searchParams: Promise.resolve({ view: 'quality', cols: 'en' }) }),
    ).rejects.toThrow('REDIRECT:/projects/p1/quality');
    await expect(
      ProjectPage({ params, searchParams: Promise.resolve({ view: 'stats' }) }),
    ).rejects.toThrow('REDIRECT:/projects/p1/cdn');
    await expect(
      ProjectPage({ params, searchParams: Promise.resolve({ tab: 'intelligence' }) }),
    ).rejects.toThrow('REDIRECT:/projects/p1/intelligence');
    expect(loadProjectPage).not.toHaveBeenCalled();
  });

  it('redirects editor deep links (?status=, ?lang=, ?key=, etc.) on /projects/[id] to /projects/[id]/translations', async () => {
    await expect(
      ProjectPage({ params, searchParams: Promise.resolve({ status: 'draft', lang: 'nl' }) }),
    ).rejects.toThrow('REDIRECT:/projects/p1/translations?status=draft&lang=nl');
    expect(loadProjectPage).not.toHaveBeenCalled();
  });

  it('renders the Project Overview on /projects/[id] and the v2 editor on /projects/[id]/translations', async () => {
    const noParams = await ProjectPage({ params });
    expect(redirect).not.toHaveBeenCalled();
    expect(child(noParams).type).toBe(ProjectOverviewDashboard);
    const trans = await TranslationsPage({ params });
    expect(child(trans).type).toBe(EditorShell);
    expect(child(trans).props).toEqual({ projectId: 'p1', userId: 'u1' });
  });

  it.each([
    ['variants', VariantsPage, []],
    ['quality', QualityPage, ['en', 'nl']],
    ['intelligence', IntelligencePage, ['en', 'nl']],
    ['releases', ReleasesPage, []],
    ['cdn', CdnPage, []],
  ] as const)('renders the %s section route', async (tab, Page, languages) => {
    const el: any = await Page({ params });
    expect(loadProjectPage).toHaveBeenCalledWith('p1', `/projects/p1/${tab}`);
    expect(child(el).type).toBe(ProjectTabView);
    expect(child(el).props).toEqual({ projectId: 'p1', projectName: 'My App', tab, languages });
  });
});
