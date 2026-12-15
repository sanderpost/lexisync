import { authenticateRequest, apiError, apiOk, corsPreflight } from '@/lib/api';
import { credentialUserId, listTasks, parseStatusFilter } from '@/lib/task-store';

export const runtime = 'nodejs';

export async function OPTIONS() {
  return corsPreflight();
}

/** Tasks in the key's organization. Same visibility as the project list. */
export async function GET(req: Request) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const status = parseStatusFilter(new URL(req.url).searchParams.get('status'));
  if (status === null) return apiError('validation_error', 'status must be open or closed.');
  const tasks = await listTasks({
    organizationId: auth.org.id,
    manage: auth.org.access.can('tasks.manage'),
    viewerId: await credentialUserId(auth.org.credentialId),
    status,
  });
  return apiOk({ tasks, manage: auth.org.access.can('tasks.manage') });
}
