import { authenticateRequest, apiError, corsPreflight, requireProject } from '@/lib/api';
import { mayDo } from '@/lib/access';
import { v1Result } from '@/lib/task-http';
import { closeTask, credentialUserId } from '@/lib/task-store';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; taskId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * Close a task. source:write and tasks.manage close any task. The assignee's
 * key closes their own when the key may do that work (translate or review).
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId, taskId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  return v1Result(
    await closeTask({
      organizationId: auth.org.id,
      projectId,
      taskId,
      manage: mayDo(auth.org, 'tasks.manage'),
      viewerId: await credentialUserId(auth.org.credentialId),
      canDoWork: (type, language) =>
        mayDo(auth.org, type === 'translate' ? 'translate' : 'review', language),
    }),
  );
}
