import { DashboardShell } from '@/components/dashboard-shell';
import { CatalogEditor } from '@/components/catalog-editor';
import { ProjectTabView } from '@/components/editor/project-tab-view';
import { catalogTabFor, projectTabHref, type ProjectTab } from '@/lib/editor-v2/project-routes';
import { editorV2Enabled, loadProjectPage, projectLanguageCodes } from './load-project';

/**
 * ED-22: one project section (quality / intelligence / releases / cdn) as its
 * own route. With Editor v2 off the section opens in the v1 catalog editor.
 */
export async function renderProjectTab(
  projectId: string,
  tab: Exclude<ProjectTab, 'translations'>,
) {
  const ctx = await loadProjectPage(projectId, projectTabHref(projectId, tab));
  if (!editorV2Enabled()) {
    return (
      <DashboardShell {...ctx.shell}>
        <CatalogEditor projectId={ctx.project.id} initialTab={catalogTabFor(tab)} />
      </DashboardShell>
    );
  }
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
