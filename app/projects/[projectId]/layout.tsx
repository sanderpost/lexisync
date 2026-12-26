import { DashboardShell } from '@/components/dashboard-shell';
import { ProjectLayoutChrome, ProjectReleaseSwitcher } from '@/components/project-layout-chrome';
import { loadProjectPage } from './load-project';

/**
 * UX-03: shared project chrome. The top navbar and the project tab bar are
 * rendered once here, so switching between project tabs (overview, translations,
 * variants, quality, intelligence, releases, cdn, settings, import, memory)
 * keeps them mounted with no redraw or layout shift.
 */
export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  // Same sign-in, onboarding, two-factor and project access checks as the pages.
  const ctx = await loadProjectPage(projectId, `/projects/${encodeURIComponent(projectId)}`);
  return (
    <DashboardShell
      {...ctx.shell}
      projectContextSlot={<ProjectReleaseSwitcher projectId={ctx.project.id} />}
    >
      <ProjectLayoutChrome projectId={ctx.project.id}>{children}</ProjectLayoutChrome>
    </DashboardShell>
  );
}
