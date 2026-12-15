import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { sessionResult } from '@/lib/task-http';
import { closeTask } from '@/lib/task-store';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; taskId: string }> };

/**
 * Close a task. A manager closes any task. The assignee closes their own.
 * Someone else gets 403, including when the task does not exist, so an id
 * does not reveal a task they cannot see. A manager gets 404 for a missing task.
 */
export async function POST(_req: Request, ctx: Ctx) {
  const { projectId, taskId } = await ctx.params;
  const gate = await requireSessionProject(projectId, 'read');
  if ('error' in gate) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }
  return sessionResult(
    await closeTask({
      organizationId: gate.organizationId,
      projectId,
      taskId,
      manage: gate.access.can('tasks.manage'),
      viewerId: gate.actor.userId,
    }),
  );
}
