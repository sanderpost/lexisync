import { DashboardShell } from '@/components/dashboard-shell';
import { ProjectQualityPanel } from '@/components/project-quality-panel';
import { editorV2Enabled, loadProjectPage } from '../load-project';
import { renderProjectTab } from '../project-tab-page';

export default async function ProjectQualityPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  // ED-22: with Editor v2 on this is the "Kwaliteit" project tab.
  if (editorV2Enabled()) return renderProjectTab(projectId, 'quality');
  const ctx = await loadProjectPage(projectId, `/projects/${projectId}/quality`);
  return (
    <DashboardShell {...ctx.shell}>
      <div className="p-4" data-testid="quality-page">
        <ProjectQualityPanel projectId={ctx.project.id} languages={[]} />
      </div>
    </DashboardShell>
  );
}
