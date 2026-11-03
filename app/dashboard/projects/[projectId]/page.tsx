import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { DashboardShell } from '@/components/dashboard-shell';
import { CatalogEditor } from '@/components/catalog-editor';
import { EditorShell } from '@/components/editor/editor-shell';

export default async function ProjectCatalogPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect(`/login?returnTo=/dashboard/projects/${projectId}`);
  }
  if (!session.organizationId) redirect('/onboarding/1');

  const [org, user] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
    }),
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
      {process.env.NEXT_PUBLIC_EDITOR_V2 === '1' ? (
        <EditorShell projectId={project.id} />
      ) : (
        <CatalogEditor projectId={project.id} />
      )}
    </DashboardShell>
  );
}
