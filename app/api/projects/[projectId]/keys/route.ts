import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSession } from '@/lib/session';
import { createScopedCredential, ALL_SCOPES, parseScopes } from '@/lib/auth';
import { generateApiKey } from '@/lib/utils';
import { writeAuditLog } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

async function requireSessionOrg() {
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId || !session.organizationId) return null;
  return session;
}

async function ensureProjectOwnership(session: any, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: session.organizationId },
    select: { id: true, organizationId: true, sourceLanguage: true },
  });
  return project;
}

export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const session = await requireSessionOrg();
  if (!session?.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const project = await ensureProjectOwnership(session, projectId);
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const credentials = await prisma.apiCredential.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      scopes: true,
      revokedAt: true,
      expiresAt: true,
      lastUsedAt: true,
      createdAt: true,
      key: true,
    },
  });

  return NextResponse.json({
    availableScopes: ALL_SCOPES,
    credentials: credentials.map((c) => ({
      id: c.id,
      name: c.name,
      scopes: c.scopes,
      revokedAt: c.revokedAt,
      expiresAt: c.expiresAt,
      lastUsedAt: c.lastUsedAt,
      createdAt: c.createdAt,
      keyPreview: c.key ? `${c.key.slice(0, 6)}…${c.key.slice(-4)}` : null,
    })),
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const session = await requireSessionOrg();
  if (!session?.organizationId || !session.userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const project = await ensureProjectOwnership(session, projectId);
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const name = String(body.name || 'Project key').trim();
  const scopes = parseScopes(body.scopes as string[]);
  if (!scopes.length) {
    return NextResponse.json(
      { error: `scopes required (one of: ${ALL_SCOPES.join(', ')})` },
      { status: 400 },
    );
  }

  let expiresAt: Date | null = null;
  if (body.expiresAt) {
    const d = new Date(body.expiresAt);
    if (isNaN(d.getTime())) {
      return NextResponse.json({ error: 'invalid expiresAt' }, { status: 400 });
    }
    expiresAt = d;
  } else if (typeof body.expiresInDays === 'number' && body.expiresInDays > 0) {
    expiresAt = new Date(Date.now() + body.expiresInDays * 86400000);
  }

  const row = await createScopedCredential({
    organizationId: session.organizationId,
    projectId: project.id,
    name,
    scopes,
    sourceLanguage: project.sourceLanguage || 'en',
    expiresAt,
  });

  await writeAuditLog({
    action: 'project.keys.create',
    actorUserId: session.userId,
    actorEmail: session.email || null,
    targetUserId: session.userId,
    targetEmail: session.email || null,
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
    meta: { organizationId: session.organizationId, projectId: project.id, credentialId: row.id },
  });

  return NextResponse.json({
    id: row.id,
    name: row.name,
    scopes: row.scopes,
    key: row.key,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  const session = await requireSessionOrg();
  if (!session?.organizationId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const project = await ensureProjectOwnership(session, projectId);
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const row = await prisma.apiCredential.findFirst({
    where: { id, projectId: project.id },
  });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.apiCredential.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  return NextResponse.json({ ok: true, revoked: true });
}
