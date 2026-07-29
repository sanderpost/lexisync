import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { dispatchWebhooks } from '@/lib/webhooks';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

/** GET — filter issues by severity, language, namespace, status, code */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const sp = new URL(req.url).searchParams;
  const status = sp.get('status') || 'open';
  const severity = sp.get('severity') || undefined;
  const language = sp.get('language') || undefined;
  const code = sp.get('code') || undefined;
  const namespace = sp.get('namespace') || undefined;

  const issues = await prisma.qualityIssue.findMany({
    where: {
      projectId,
      ...(status !== 'all' ? { status } : {}),
      ...(severity ? { severity } : {}),
      ...(language ? { languageCode: language } : {}),
      ...(code ? { code } : {}),
    },
    orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }],
    take: Math.min(Number(sp.get('limit') || 200), 500),
    include: {
      key: { include: { namespace: { select: { name: true } } } },
    },
  });

  let filtered = issues;
  if (namespace) {
    filtered = issues.filter((i) => i.key?.namespace?.name === namespace);
  }

  return apiOk({
    issues: filtered.map((i) => ({
      id: i.id,
      code: i.code,
      severity: i.severity,
      message: i.message,
      status: i.status,
      languageCode: i.languageCode,
      keyId: i.keyId,
      namespace: i.key?.namespace?.name || (i.meta as { namespace?: string } | null)?.namespace,
      identifier: i.key?.identifier || (i.meta as { identifier?: string } | null)?.identifier,
      meta: i.meta,
      createdAt: i.createdAt.toISOString(),
      resolvedAt: i.resolvedAt?.toISOString() || null,
    })),
  });
}

/** PATCH — resolve/ignore issue { id, status: resolved|ignored|open } */
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: { id?: string; status?: string };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }
  if (!body.id || !body.status) return apiError('validation_error', 'id and status required');
  if (!['open', 'resolved', 'ignored'].includes(body.status)) {
    return apiError('validation_error', 'status must be open|resolved|ignored');
  }

  const issue = await prisma.qualityIssue.findFirst({
    where: { id: body.id, projectId },
  });
  if (!issue) return apiError('not_found', 'Issue not found', 404);

  const updated = await prisma.qualityIssue.update({
    where: { id: issue.id },
    data: {
      status: body.status,
      resolvedAt: body.status === 'open' ? null : new Date(),
    },
  });

  void dispatchWebhooks(projectId, 'issue', {
    action: 'status_change',
    issueId: updated.id,
    status: updated.status,
    code: updated.code,
  });

  return apiOk({ id: updated.id, status: updated.status });
}
