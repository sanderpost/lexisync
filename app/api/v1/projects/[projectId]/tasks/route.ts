import { authenticateRequest, apiError, corsPreflight, requireProject } from '@/lib/api';
import { v1Result } from '@/lib/task-http';
import { createTask, credentialUserId, listTasks, parseStatusFilter } from '@/lib/task-store';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const status = parseStatusFilter(new URL(req.url).searchParams.get('status'));
  if (status === null) return apiError('validation_error', 'status must be open or closed.');
  const tasks = await listTasks({
    organizationId: auth.org.id,
    projectId,
    manage: auth.org.access.can('tasks.manage'),
    viewerId: await credentialUserId(auth.org.credentialId),
    status,
  });
  return v1Result({
    ok: true,
    status: 200,
    body: { tasks, manage: auth.org.access.can('tasks.manage') },
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'tasks.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);
  const body = await req.json().catch(() => null);
  return v1Result(
    await createTask({
      organizationId: auth.org.id,
      projectId,
      actorUserId: await credentialUserId(auth.org.credentialId),
      body,
    }),
  );
}
