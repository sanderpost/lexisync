import { authenticateRequest, apiError, corsPreflight, requireProject } from '@/lib/api';
import { v1Result } from '@/lib/task-http';
import { credentialUserId, getTask } from '@/lib/task-store';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; taskId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, taskId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  return v1Result(
    await getTask({
      organizationId: auth.org.id,
      projectId,
      taskId,
      manage: auth.org.access.can('tasks.manage'),
      viewerId: await credentialUserId(auth.org.credentialId),
    }),
  );
}
