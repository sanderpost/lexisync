import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { isEditorV2On } from '@/lib/editor-v2/flag';

/** Editor v2 (incl. the ED-22 project routes) is on — default since ED-20; `NEXT_PUBLIC_EDITOR_V2=0` turns it off. */
export function editorV2Enabled(): boolean {
  return isEditorV2On();
}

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
  return {
    userId: session.userId,
    project,
    shell: {
      orgName: org.name,
      userName: user?.name || user?.email || session.email,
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
