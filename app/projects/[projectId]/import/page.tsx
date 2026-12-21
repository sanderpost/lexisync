import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import { DashboardShell } from '@/components/dashboard-shell';
import { ImportPanel } from '@/components/import-panel';
import { ExportPanel } from '@/components/export-panel';
import { ProjectBackupPanel } from '@/components/project-backup-panel';
import { ProjectTabHeader } from '@/components/editor/project-tabs';
import { listFormats } from '@/lib/formats';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

export default async function ProjectImportPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect(`/login?returnTo=/projects/${projectId}/import`);
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [org, user, project, access] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.organizationId } }),
    prisma.user.findUnique({ where: { id: session.userId } }),
    prisma.project.findFirst({
      where: { id: projectId, organizationId: session.organizationId },
      select: {
        id: true,
        name: true,
        languages: { select: { code: true, name: true }, orderBy: { code: 'asc' } },
        namespaces: { select: { name: true }, orderBy: { name: 'asc' } },
      },
    }),
    loadAccess(session.userId, session.organizationId),
  ]);
  if (!org || !project) redirect('/dashboard');

  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);

  return (
    <DashboardShell
      orgName={org.name}
      orgSlug={org.slug}
      userName={user?.name || user?.email || session.email}
      userEmail={user?.email || session.email}
      projectId={project.id}
      projectName={project.name}
      isPlatformAdmin={isPlatformAdmin}
    >
      <div className="flex min-h-0 flex-col">
        <ProjectTabHeader projectId={project.id} projectName={project.name} active={null} />
        <div className="space-y-6 p-4 sm:p-6">
          <ImportPanel projectId={project.id} canImport={access?.can('keys.write') ?? false} />
          <ExportPanel
            projectId={project.id}
            formats={listFormats()}
            languages={project.languages.map((language) => ({
              code: language.code,
              name: language.name || language.code,
            }))}
            namespaces={project.namespaces.map((namespace) => namespace.name)}
          />
          {access?.can('project.manage') && <ProjectBackupPanel projectId={project.id} />}
        </div>
      </div>
    </DashboardShell>
  );
}
