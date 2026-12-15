import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { sessionResult } from '@/lib/task-http';
import { createTask, listTasks, parseStatusFilter } from '@/lib/task-store';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

/** Tasks in this project: every task for a manager, otherwise only your own. */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const gate = await requireSessionProject(projectId, 'read');
  if ('error' in gate) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }
  const status = parseStatusFilter(new URL(req.url).searchParams.get('status'));
  if (status === null) {
    return NextResponse.json({ error: 'status must be open or closed.' }, { status: 400 });
  }
  const tasks = await listTasks({
    organizationId: gate.organizationId,
    projectId,
    manage: gate.access.can('tasks.manage'),
    viewerId: gate.actor.userId,
    status,
  });
  return NextResponse.json({ tasks, manage: gate.access.can('tasks.manage') });
}

/** Create a task. Owner, admin and manager only. */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const gate = await requireSessionProject(projectId, 'tasks.manage');
  if ('error' in gate) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }
  const body = await req.json().catch(() => null);
  return sessionResult(
    await createTask({
      organizationId: gate.organizationId,
      projectId,
      actorUserId: gate.actor.userId,
      body,
    }),
  );
}
