import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { loadAccess } from '@/lib/authz';
import type { Action } from '@/lib/permissions';

/**
 * The signed-in member's project, if their role allows `action` (P2-02). `access` tells routes what
 * more they may do, for example per language (translators and reviewers) or other actions.
 */
export async function requireSessionProject(projectId: string, action: Action) {
  const session = await getSession();
  if (!session.isLoggedIn || !session.organizationId) {
    return { error: 'Unauthorized' as const, status: 401 as const };
  }
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: session.organizationId },
    select: {
      id: true,
      organizationId: true,
      autoTranslateConfig: true,
      styleGuide: true,
      updatedAt: true,
    },
  });
  if (!project) {
    return { error: 'Not found' as const, status: 404 as const };
  }
  const access = session.userId ? await loadAccess(session.userId, session.organizationId) : null;
  if (!access) return { error: 'Unauthorized' as const, status: 401 as const };
  if (!access.can(action)) return { error: 'Forbidden' as const, status: 403 as const };
  return {
    session,
    project,
    access,
    organizationId: session.organizationId as string,
    actor: {
      userId: session.userId || null,
      email: session.email || null,
      userEmail: session.email || null,
    },
  };
}
