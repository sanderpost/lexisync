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
  editorV2Enabled: () => process.env.NEXT_PUBLIC_EDITOR_V2 === '1',
  loadProjectPage,
  projectLanguageCodes,
}));
vi.mock('@/components/dashboard-shell', () => ({ DashboardShell: () => null }));
vi.mock('@/components/catalog-editor', () => ({ CatalogEditor: () => null }));
vi.mock('@/components/editor/editor-shell', () => ({ EditorShell: () => null }));
vi.mock('@/components/editor/project-tab-view', () => ({ ProjectTabView: () => null }));
vi.mock('@/components/project-quality-panel', () => ({ ProjectQualityPanel: () => null }));

import ProjectPage from './page';
import QualityPage from './quality/page';
import IntelligencePage from './intelligence/page';
import ReleasesPage from './releases/page';
import CdnPage from './cdn/page';
import { CatalogEditor } from '@/components/catalog-editor';
import { EditorShell } from '@/components/editor/editor-shell';
import { ProjectTabView } from '@/components/editor/project-tab-view';
import { ProjectQualityPanel } from '@/components/project-quality-panel';

const params = Promise.resolve({ projectId: 'p1' });
// The page element is <DashboardShell>{child}</DashboardShell>.
const child = (el: any) => {
  const c = el.props.children;
  return c.type === 'div' ? c.props.children : c;
};

const before = process.env.NEXT_PUBLIC_EDITOR_V2;
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  process.env.NEXT_PUBLIC_EDITOR_V2 = before;
});

describe('project routes (ED-22), Editor v2 on', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_EDITOR_V2 = '1';
  });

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

  it('renders the v2 editor on /projects/[id]', async () => {
    const el = await ProjectPage({ params, searchParams: Promise.resolve({ status: 'draft' }) });
    expect(redirect).not.toHaveBeenCalled();
    expect(child(el).type).toBe(EditorShell);
    expect(child(el).props).toEqual({ projectId: 'p1', userId: 'u1' });
    const noParams = await ProjectPage({ params });
    expect(child(noParams).type).toBe(EditorShell);
  });

  it.each([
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

describe('project routes (ED-22), Editor v2 off: v1 unchanged', () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_EDITOR_V2;
  });

  it('keeps ?view= / ?tab= on the v1 catalog editor (no redirect)', async () => {
    const el = await ProjectPage({
      params,
      searchParams: Promise.resolve({ tab: 'intelligence' }),
    });
    expect(redirect).not.toHaveBeenCalled();
    expect(child(el).type).toBe(CatalogEditor);
    expect(child(el).props).toEqual({ projectId: 'p1' });
  });

  it('keeps the v1 quality page', async () => {
    const el: any = await QualityPage({ params });
    expect(child(el).type).toBe(ProjectQualityPanel);
  });

  it.each([
    ['intelligence', IntelligencePage, 'intelligence'],
    ['releases', ReleasesPage, 'releases'],
    ['cdn', CdnPage, 'stats'],
  ] as const)('opens /%s in the v1 catalog editor', async (_tab, Page, initialTab) => {
    const el: any = await Page({ params });
    expect(child(el).type).toBe(CatalogEditor);
    expect(child(el).props).toEqual({ projectId: 'p1', initialTab });
  });
});
