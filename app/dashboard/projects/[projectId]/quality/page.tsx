import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { ProjectQualityPanel } from '@/components/project-quality-panel';

export default async function ProjectQualityPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect(`/login?returnTo=/dashboard/projects/${projectId}/quality`);
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const [org, user] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.organizationId } }),
    prisma.user.findUnique({ where: { id: session.userId } }),
  ]);
  if (!org) redirect('/onboarding/1');
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: org.id },
  });
  if (!project) redirect('/dashboard');
  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);
  return (
    <DashboardShell
      orgName={org.name}
      plan={org.plan}
      userName={user?.name || user?.email || session.email}
      isPlatformAdmin={isPlatformAdmin}
    >
      <div className="p-4" data-testid="quality-page">
        <ProjectQualityPanel
          projectId={project.id}
          languages={[]}
        />
      </div>
    </DashboardShell>
  );
}