import {
  authenticateRequest,
  apiOk,
  apiError,
  apiGate,
  apiGateAll,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { runBulk, type BulkAction } from '@/lib/bulk';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * POST bulk ops
 * { action: approve|reject|reopen|delete|restore_latest|tag_origin,
 *   filter: { languageCode?, namespace?, origin?, reviewStatus?, stale?, keyIds? },
 *   origin?, limit? }
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    action?: BulkAction;
    filter?: {
      languageCode?: string;
      namespace?: string;
      origin?: string;
      reviewStatus?: string;
      stale?: boolean;
      keyIds?: string[];
    };
    origin?: string;
    limit?: number;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const allowed: BulkAction[] = [
    'approve',
    'reject',
    'reopen',
    'delete',
    'restore_latest',
    'tag_origin',
  ];
  if (!body.action || !allowed.includes(body.action)) {
    return apiError('validation_error', `action must be one of ${allowed.join('|')}`);
  }

  // Reviews need review rights, the rest writes translations; per language when one is given (P2-02).
  const need = ['approve', 'reject', 'reopen'].includes(body.action) ? 'review' : 'translate';
  const lang = body.filter?.languageCode;
  const denied = lang ? apiGate(auth.org, need, lang) : apiGateAll(auth.org, need);
  if (denied) return denied;

  try {
    const result = await runBulk({
      projectId,
      action: body.action,
      filter: body.filter || {},
      origin: body.origin,
      limit: body.limit,
    });
    return apiOk(result);
  } catch (e) {
    return apiError('bulk_failed', e instanceof Error ? e.message : 'Bulk failed', 400);
  }
}
