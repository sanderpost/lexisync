import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import { editorAccess } from '@/lib/editor-v2/access';
import { can } from '@/lib/permissions';
import { twoFactorGatePath } from '@/lib/two-factor-gate';

/**
 * Shared auth + project lookup for the /projects/[projectId] pages. Redirects
 * to login, onboarding or the dashboard like the original catalog page.
 */
export async function loadProjectPage(projectId: string, returnTo: string) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) {
    redirect(`/login?returnTo=${returnTo}`);
  }
  if (!session.organizationId) redirect('/onboarding/1');
  const gate = await twoFactorGatePath(session.userId, session.organizationId);
  if (gate) redirect(gate);

  const [org, user] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.organizationId } }),
    prisma.user.findUnique({ where: { id: session.userId } }),
  ]);
  if (!org) redirect('/onboarding/1');

  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: org.id },
  });
  if (!project) redirect('/dashboard');
  const member = await loadAccess(session.userId, org.id);
  if (!member) redirect('/dashboard');

  const { resolveIsPlatformAdmin } = await import('@/lib/resolve-admin');
  const isPlatformAdmin = await resolveIsPlatformAdmin(session.userId);
  return {
    userId: session.userId,
    /** P2-02: what the member may edit in the editor. */
    access: editorAccess(member.principal),
    /** UX-01: whether the member may publish to CDN from Overview. */
    canPublish: can(member.principal, 'publish'),
    project,
    shell: {
      orgName: org.name,
      orgSlug: org.slug,
      userName: user?.name || user?.email || session.email,
      userEmail: user?.email || session.email,
      projectId: project.id,
      projectName: project.name,
      isPlatformAdmin,
    },
  };
}

/** Language codes of a project (quality / intelligence panels). */
export async function projectLanguageCodes(projectId: string): Promise<string[]> {
  const langs = await prisma.projectLanguage.findMany({
    where: { projectId },
    select: { code: true },
    orderBy: { code: 'asc' },
  });
  return langs.map((l) => l.code);
}
