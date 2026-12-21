import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import { DashboardShell } from '@/components/dashboard-shell';
import { TmGlossaryPanel } from '@/components/tm-glossary-panel';
import { ProjectTabHeader } from '@/components/editor/project-tabs';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

export default async function ProjectMemoryPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect(`/login?returnTo=/projects/${projectId}/memory`);
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [org, user, project, access] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.organizationId } }),
    prisma.user.findUnique({ where: { id: session.userId } }),
    prisma.project.findFirst({
      where: { id: projectId, organizationId: session.organizationId },
      select: { id: true, name: true },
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
        <div className="p-4 sm:p-6">
          <TmGlossaryPanel
            projectId={project.id}
            canImport={access?.can('project.manage') ?? false}
          />
        </div>
      </div>
    </DashboardShell>
  );
}
