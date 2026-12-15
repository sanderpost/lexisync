import {
  authenticateRequest,
  apiForbidden,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { createTranslateJob } from '@/lib/i18n-intelligence/jobs';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

type CreateBody = {
  type?: 'auto' | 'bulk' | 'refresh_stale' | 'fill_missing' | 'suggest';
  trigger?: 'source_write' | 'sync' | 'api' | 'dashboard' | 'schedule';
  targetLanguages?: string[];
  policyOverride?: Record<string, unknown>;
  /** When omitted, the server generates a key from projectId + timestamp. */
  idempotencyKey?: string;
  segmentLimit?: number;
};

/**
 * POST — create a translate job.
 *
 * Body: { type?, trigger?, targetLanguages?, policyOverride?, idempotencyKey?, segmentLimit? }
 *
 * Returns the new (or reused) jobId, itemCount, targetLanguages, and `reused`.
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'translate');
  if ('error' in auth) return auth.error;
  // Jobs work in every language: not for translators and reviewers (P2-02).
  if (!auth.org.access.canAll('translate'))
    return apiForbidden('Your API key may not do this in every language.');
  if (!(await rateLimit({ key: `jobs:${auth.org.id}`, limit: 60, windowMs: 3_600_000 })).ok) {
    return apiError('rate_limited', 'Too many translate jobs', 429);
  }
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: CreateBody = {};
  try {
    body = (await req.json()) as CreateBody;
  } catch {
    /* empty body ok */
  }

  // Side-channel: caller-provided idempotency key (e.g. SDK retries) takes
  // precedence; otherwise generate one so the unique key always exists.
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && body.idempotencyKey.length > 0
      ? body.idempotencyKey
      : `api:${projectId}:${Date.now()}`;

  try {
    const out = await createTranslateJob({
      organizationId: auth.org.id,
      projectId,
      type: body.type,
      trigger: body.trigger,
      targetLanguages: body.targetLanguages,
      policyOverride: body.policyOverride as never,
      idempotencyKey,
      segmentLimit: body.segmentLimit,
    });
    return apiOk({
      jobId: out.jobId,
      status: out.status,
      itemCount: out.itemCount,
      targetLanguages: out.targetLanguages,
      reused: out.reused,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = msg === 'ai_disabled_by_platform_admin' ? 403 : 400;
    return apiError(msg, msg, status);
  }
}
