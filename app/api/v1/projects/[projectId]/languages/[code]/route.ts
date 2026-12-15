import prisma from '@/lib/prisma';
import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; code: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId, code: raw } = await ctx.params;
  const code = decodeURIComponent(raw).toLowerCase();
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  if (code === project.referenceLng) {
    return apiError(
      'conflict',
      'Cannot remove the reference/source language. Change referenceLng first.',
      409,
    );
  }

  const existing = await prisma.projectLanguage.findUnique({
    where: { projectId_code: { projectId, code } },
  });
  if (!existing) {
    return apiError('not_found', `Language ${code} is not registered on this project`, 404);
  }

  await prisma.projectLanguage.delete({
    where: { projectId_code: { projectId, code } },
  });

  return apiOk({ ok: true, removed: code });
}
