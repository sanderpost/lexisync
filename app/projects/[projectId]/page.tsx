import { redirect } from 'next/navigation';
import { DashboardShell } from '@/components/dashboard-shell';
import { ProjectOverviewDashboard } from '@/components/project-overview-dashboard';
import { legacyTabRedirect } from '@/lib/editor-v2/project-routes';
import { loadProjectOverview } from '@/lib/project-overview';
import { loadProjectPage } from './load-project';

export default async function ProjectOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  // ED-22 / UX-01: old ?view= / ?tab= URLs and editor deep links (?key=, ?lang=, ?status=, etc.)
  // redirect cleanly to their target project section route.
  const target = legacyTabRedirect(projectId, (await searchParams) ?? {});
  if (target) redirect(target);
  const ctx = await loadProjectPage(projectId, `/projects/${projectId}`);
  const overview = await loadProjectOverview(ctx.project.id);
  return (
    <DashboardShell {...ctx.shell}>
      <ProjectOverviewDashboard initialData={overview} canPublish={ctx.canPublish} />
    </DashboardShell>
  );
}
