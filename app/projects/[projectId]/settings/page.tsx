import { redirect } from 'next/navigation';
import Link from 'next/link';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import { DashboardShell } from '@/components/dashboard-shell';
import { ProjectSettingsView } from '@/components/project-settings-view';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

export default async function ProjectSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams?: Promise<{ section?: string | string[] }>;
}) {
  const sp = (await searchParams) ?? {};
  const initialSection = typeof sp.section === 'string' ? sp.section : undefined;
  const { projectId } = await params;
  // UI-10: Content variants moved from Project Settings to their own Variants tab.
  if (initialSection === 'variants' || initialSection === 'content-variants') {
    redirect('/projects/' + encodeURIComponent(projectId) + '/variants');
  }
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect(`/login?returnTo=/projects/${projectId}/settings`);
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [org, user, project, access] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
    }),
    prisma.user.findUnique({ where: { id: session.userId } }),
    prisma.project.findFirst({
      where: { id: projectId, organizationId: session.organizationId },
      include: { _count: { select: { languages: true } }, languages: true },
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
      <ProjectSettingsView
        projectId={project.id}
        projectName={project.name}
        referenceLng={project.referenceLng}
        languageCount={project._count.languages}
        reviewQueueThreshold={project.reviewQueueThreshold}
        canManageProject={access?.can('project.manage') ?? false}
        initialSection={initialSection}
        languages={project.languages.map((l) => ({
          code: l.code,
          name: l.name || l.code,
          isSource: l.isSource,
          reviewRequired: l.reviewRequired === true,
        }))}
      />
    </DashboardShell>
  );
}
