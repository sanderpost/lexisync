import { DashboardShell } from '@/components/dashboard-shell';
import { ProjectTabView } from '@/components/editor/project-tab-view';
import { projectTabHref, type ProjectTab } from '@/lib/editor-v2/project-routes';
import { loadProjectPage, projectLanguageCodes } from './load-project';

/**
 * ED-22 / NAV-03: one project section (quality / intelligence / releases / cdn) as its
 * own route.
 */
export async function renderProjectTab(
  projectId: string,
  tab: Exclude<ProjectTab, 'overview' | 'translations' | 'settings'>,
) {
  const ctx = await loadProjectPage(projectId, projectTabHref(projectId, tab));
  const languages =
    tab === 'quality' || tab === 'intelligence' ? await projectLanguageCodes(ctx.project.id) : [];
  return (
    <DashboardShell {...ctx.shell}>
      <ProjectTabView
        projectId={ctx.project.id}
        projectName={ctx.project.name}
        tab={tab}
        languages={languages}
      />
    </DashboardShell>
  );
}
