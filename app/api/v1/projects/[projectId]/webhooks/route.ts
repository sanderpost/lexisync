import { randomBytes } from 'crypto';
import prisma from '@/lib/prisma';
import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { WEBHOOK_EVENTS } from '@/lib/webhook-events';

export const runtime = 'nodejs';
export async function OPTIONS() {
  return corsPreflight();
}

type Ctx = { params: Promise<{ projectId: string }> };

const EVENTS = WEBHOOK_EVENTS;

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const rows = await prisma.webhookEndpoint.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
  });
  return apiOk({
    webhooks: rows.map((r) => ({
      id: r.id,
      url: r.url,
      events: r.events,
      enabled: r.enabled,
      hasSecret: Boolean(r.secret),
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

/** POST { url, events[], secret? } */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: { url?: string; events?: string[]; secret?: string };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }
  if (!body.url?.startsWith('http')) {
    return apiError('validation_error', 'url must be http(s)');
  }
  const events = (body.events || ['publish']).filter((e) =>
    (EVENTS as readonly string[]).includes(e),
  );
  if (!events.length) return apiError('validation_error', 'events required');

  const secret = body.secret || randomBytes(16).toString('hex');
  const row = await prisma.webhookEndpoint.create({
    data: {
      projectId,
      url: body.url,
      events,
      secret,
      enabled: true,
    },
  });
  return apiOk(
    {
      id: row.id,
      url: row.url,
      events: row.events,
      secret, // shown once
      enabled: row.enabled,
    },
    { status: 201 },
  );
}

/** DELETE ?id= */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'project.manage');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const id = new URL(req.url).searchParams.get('id');
  if (!id) return apiError('validation_error', 'id required');
  await prisma.webhookEndpoint.deleteMany({ where: { id, projectId } });
  return apiOk({ ok: true });
}
