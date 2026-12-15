import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { sessionResult } from '@/lib/task-http';
import { getTask } from '@/lib/task-store';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string; taskId: string }> };

/** One task, with its keys and progress. Hidden tasks are not found. */
export async function GET(_req: Request, ctx: Ctx) {
  const { projectId, taskId } = await ctx.params;
  const gate = await requireSessionProject(projectId, 'read');
  if ('error' in gate) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }
  return sessionResult(
    await getTask({
      organizationId: gate.organizationId,
      projectId,
      taskId,
      manage: gate.access.can('tasks.manage'),
      viewerId: gate.actor.userId,
    }),
  );
}
