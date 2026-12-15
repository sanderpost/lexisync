import {
  authenticateRequest,
  apiOk,
  apiError,
  apiGate,
  apiGateAll,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { applyReview, type ReviewAction } from '@/lib/review';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * POST review-lite
 * { action: approve|reject|reopen|edit_and_approve,
 *   translationId? | { keyId, languageCode },
 *   value? // edit_and_approve }
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    action?: ReviewAction;
    translationId?: string;
    keyId?: string;
    identifier?: string;
    namespace?: string;
    languageCode?: string;
    value?: string;
    reason?: string;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const action = body.action;
  if (!action || !['approve', 'reject', 'reopen', 'edit_and_approve'].includes(action)) {
    return apiError('validation_error', 'action must be approve|reject|reopen|edit_and_approve');
  }

  // Reviewers review in their languages only (P2-02).
  const reviewLang =
    body.languageCode ??
    (body.translationId
      ? (
          await (
            await import('@/lib/prisma')
          ).default.translation.findUnique({
            where: { id: body.translationId },
            select: { languageCode: true },
          })
        )?.languageCode
      : undefined);
  const denied = reviewLang
    ? apiGate(auth.org, 'review', reviewLang)
    : apiGateAll(auth.org, 'review');
  if (denied) return denied;

  try {
    let keyId = body.keyId;
    if (!keyId && body.identifier) {
      const nsName = body.namespace || 'common';
      const key = await (
        await import('@/lib/prisma')
      ).default.key.findFirst({
        where: {
          identifier: body.identifier,
          namespace: { projectId, name: nsName },
        },
        select: { id: true },
      });
      if (!key) return apiError('not_found', 'Key not found', 404);
      keyId = key.id;
    }
    const result = await applyReview({
      projectId,
      action,
      translationId: body.translationId,
      keyId,
      languageCode: body.languageCode,
      value: body.value,
      reason: body.reason,
      actor: { userId: null, email: null },
    });
    return apiOk(result);
  } catch (e) {
    return apiError('review_failed', e instanceof Error ? e.message : 'Review failed', 400);
  }
}
