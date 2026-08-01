import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';

export async function requireSessionProject(projectId: string) {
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
  return {
    session,
    project,
    organizationId: session.organizationId as string,
    actor: {
      userId: session.userId || null,
      email: session.email || null,
      userEmail: session.email || null,
    },
  };
}
