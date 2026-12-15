import { NextResponse } from 'next/server';
import { requireSessionAccess } from '@/lib/authz';
import { listTasks, parseStatusFilter } from '@/lib/task-store';

export const runtime = 'nodejs';

/** Tasks in the current organization: every task, or only your own. */
export async function GET(req: Request) {
  const gate = await requireSessionAccess('read');
  if ('error' in gate) return gate.error;
  const status = parseStatusFilter(new URL(req.url).searchParams.get('status'));
  if (status === null) {
    return NextResponse.json({ error: 'status must be open or closed.' }, { status: 400 });
  }
  const tasks = await listTasks({
    organizationId: gate.organizationId,
    manage: gate.access.can('tasks.manage'),
    viewerId: gate.userId,
    status,
  });
  return NextResponse.json({ tasks, manage: gate.access.can('tasks.manage') });
}
