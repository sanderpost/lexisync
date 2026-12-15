import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, requireSessionAccess, scopesBeyondRole, type Access } from '@/lib/authz';
import { createScopedCredential, ALL_SCOPES, parseScopes } from '@/lib/auth';
import { generateApiKey } from '@/lib/utils';
import { apiKeyPreview, hashApiKey } from '@/lib/api-key-hash';
import { auditLogData, writeAuditLog } from '@/lib/audit-log';
import { clientIp } from '@/lib/rate-limit';

type SessionBits = { userId: string; email?: string | null; organizationId: string };

function fail(status: number, code: string, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, code, ...extra }, { status });
}

/**
 * Owners and admins (org.manage) may change any key. Managers and developers may change only a
 * key they created. A key with no creator, and the organization secret and public key, are org.manage.
 */
function mayChangeKey(access: Access, userId: string, createdById: string | null): boolean {
  if (access.can('org.manage')) return true;
  return access.can('apikeys.manage') && createdById === userId;
}

function auditInput(
  req: Request,
  session: SessionBits,
  action: string,
  meta: Record<string, unknown>,
) {
  return auditLogData({
    action,
    actorUserId: session.userId,
    actorEmail: session.email || null,
    targetUserId: session.userId,
    targetEmail: session.email || null,
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
    meta: { organizationId: session.organizationId, ...meta },
  });
}

/** Audit line for a create. The secret itself is never written here. */
async function audit(
  req: Request,
  session: SessionBits,
  action: string,
  meta: Record<string, unknown>,
) {
  await writeAuditLog({
    action,
    actorUserId: session.userId,
    actorEmail: session.email || null,
    targetUserId: session.userId,
    targetEmail: session.email || null,
    ip: clientIp(req),
    userAgent: req.headers.get('user-agent'),
    meta: { organizationId: session.organizationId, ...meta },
  });
}

/** Legacy org keys + scoped credentials. Secrets stay hashed; the list is previews and metadata. */
export async function GET() {
  const auth = await requireSessionAccess('read');
  if ('error' in auth && auth.error) return auth.error;
  const { session } = auth;
  const userId = auth.userId;

  const [org, credentials] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: {
        apiKeyPreview: true,
        publicApiKeyPreview: true,
        id: true,
        createdAt: true,
      },
    }),
    prisma.apiCredential.findMany({
      where: { organizationId: session.organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        scopes: true,
        revokedAt: true,
        lastUsedAt: true,
        createdAt: true,
        expiresAt: true,
        keyPreview: true,
        projectId: true,
        createdById: true,
        project: { select: { name: true } },
      },
    }),
  ]);
  if (!org) return fail(404, 'not_found', 'Not found');

  const creatorIds = [
    ...new Set(credentials.map((c) => c.createdById).filter((id): id is string => Boolean(id))),
  ];
  const creators = creatorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: creatorIds } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const creatorById = new Map(creators.map((u) => [u.id, u]));

  // Keys are stored hashed (P1-09): only previews are returned.
  return NextResponse.json({
    id: org.id,
    apiKey: org.apiKeyPreview,
    publicApiKey: org.publicApiKeyPreview,
    canCreate: auth.access.can('apikeys.manage'),
    canRotateLegacy: auth.access.can('org.manage'),
    legacy: {
      createdAt: org.createdAt,
      secret: { preview: org.apiKeyPreview, rotateRecommended: true },
      public: { preview: org.publicApiKeyPreview, rotateRecommended: true },
    },
    availableScopes: ALL_SCOPES,
    credentials: credentials.map((c) => ({
      id: c.id,
      name: c.name,
      scopes: c.scopes,
      revokedAt: c.revokedAt,
      lastUsedAt: c.lastUsedAt,
      createdAt: c.createdAt,
      expiresAt: c.expiresAt,
      keyPreview: c.keyPreview,
      projectId: c.projectId,
      projectName: c.project?.name ?? null,
      creator: c.createdById ? (creatorById.get(c.createdById) ?? null) : null,
      // Null createdById: organization keys and credentials from before creators were recorded.
      rotateRecommended: c.createdById == null,
      canRotate: !c.revokedAt && mayChangeKey(auth.access, userId, c.createdById),
      canRevoke: !c.revokedAt && mayChangeKey(auth.access, userId, c.createdById),
    })),
  });
}

/**
 * Rotate org keys and/or create or rotate a scoped credential.
 *
 * Body:
 * - { action: 'rotate', which: 'secret' | 'public' | 'both' } — legacy org keys (org.manage)
 * - { action: 'rotate', id } — revoke that credential and return a new secret once
 * - { name, scopes } — create a scoped credential (secret returned once)
 */
export async function POST(req: Request) {
  const auth = await requireSessionAccess('apikeys.manage');
  if ('error' in auth && auth.error) return auth.error;
  const { session } = auth;
  const actor = {
    userId: auth.userId,
    email: session.email,
    organizationId: auth.organizationId,
  };

  const body = await req.json().catch(() => ({}));
  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'rotate' && typeof body.id === 'string' && body.id) {
    const existing = await prisma.apiCredential.findFirst({
      where: { id: body.id, organizationId: actor.organizationId, revokedAt: null },
      select: {
        id: true,
        name: true,
        scopes: true,
        projectId: true,
        sourceLanguage: true,
        expiresAt: true,
        createdById: true,
      },
    });
    if (!existing) return fail(404, 'not_found', 'Not found');
    if (!mayChangeKey(auth.access, actor.userId, existing.createdById)) return forbidden();

    const scopes = parseScopes(existing.scopes);
    if (!scopes.length) {
      return fail(400, 'scopes_required', `scopes required (one of: ${ALL_SCOPES.join(', ')})`);
    }
    // The replacement is created by the person rotating, so it is capped by their role.
    const beyond = scopesBeyondRole(auth.access, scopes);
    if (beyond.length) {
      return fail(
        403,
        'scopes_forbidden',
        'Your role does not allow the scopes: ' + beyond.join(', '),
        {
          scopes: beyond,
        },
      );
    }

    const plain = generateApiKey('sk');
    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.apiCredential.create({
        data: {
          organizationId: actor.organizationId,
          projectId: existing.projectId,
          name: existing.name,
          key: hashApiKey(plain),
          keyPreview: apiKeyPreview(plain),
          scopes,
          sourceLanguage: (existing.sourceLanguage || 'en').toLowerCase(),
          expiresAt: existing.expiresAt && existing.expiresAt > now ? existing.expiresAt : null,
          createdById: actor.userId,
        },
      });
      await tx.apiCredential.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });
      await tx.auditLog.create({
        data: auditInput(req, actor, 'org.keys.rotate', {
          kind: 'credential',
          credentialId: existing.id,
          replacementId: row.id,
          scopes,
        }),
      });
      return row;
    });

    return NextResponse.json({
      id: created.id,
      name: created.name,
      scopes: created.scopes,
      // Plaintext shown once, in this response only.
      key: plain,
      createdAt: created.createdAt,
      rotatedFrom: existing.id,
    });
  }

  if (action === 'rotate') {
    // The organization-wide keys: owners and admins only.
    if (!auth.access.can('org.manage')) return forbidden();
    const which = body.which as string | undefined;
    if (which !== 'secret' && which !== 'public' && which !== 'both') {
      return fail(400, 'invalid', 'which must be secret | public | both');
    }

    const data: {
      apiKey?: string;
      apiKeyPreview?: string;
      publicApiKey?: string;
      publicApiKeyPreview?: string;
    } = {};
    let newSecret: string | undefined;
    let newPublic: string | undefined;
    if (which === 'secret' || which === 'both') {
      newSecret = generateApiKey('sk');
      data.apiKey = hashApiKey(newSecret);
      data.apiKeyPreview = apiKeyPreview(newSecret);
    }
    if (which === 'public' || which === 'both') {
      newPublic = generateApiKey('pub');
      data.publicApiKey = hashApiKey(newPublic);
      data.publicApiKeyPreview = apiKeyPreview(newPublic);
    }

    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: actor.organizationId },
        data,
        select: { id: true },
      });
      await tx.auditLog.create({
        data: auditInput(req, actor, 'org.keys.rotate', {
          kind: 'legacy',
          which,
          rotatedSecret: which === 'secret' || which === 'both',
          rotatedPublic: which === 'public' || which === 'both',
        }),
      });
    });

    return NextResponse.json({
      ok: true,
      which,
      // Plaintext shown once, in this response only.
      apiKey: newSecret ?? null,
      publicApiKey: newPublic ?? null,
      note:
        which === 'secret' || which === 'both'
          ? 'Update CLI/CI env vars (LEXISYNC_API_KEY). Old secret stops working immediately.'
          : 'Old public key stops working immediately.',
    });
  }

  // Create scoped credential
  const name =
    String(body.name || 'Scoped key')
      .trim()
      .slice(0, 120) || 'Scoped key';
  const scopes = parseScopes(body.scopes as string[]);
  if (!scopes.length) {
    return fail(400, 'scopes_required', `scopes required (one of: ${ALL_SCOPES.join(', ')})`);
  }

  // A credential never does more than the member who creates it.
  const beyond = scopesBeyondRole(auth.access, scopes);
  if (beyond.length) {
    return fail(
      403,
      'scopes_forbidden',
      'Your role does not allow the scopes: ' + beyond.join(', '),
      {
        scopes: beyond,
      },
    );
  }

  const row = await createScopedCredential({
    organizationId: auth.organizationId,
    name,
    scopes,
    createdById: auth.userId,
  });
  await audit(req, actor, 'org.keys.create', {
    credentialId: row.id,
    name: row.name,
    scopes: row.scopes,
  });
  return NextResponse.json({
    id: row.id,
    name: row.name,
    scopes: row.scopes,
    key: row.key,
    createdAt: row.createdAt,
  });
}

/** Revoke scoped credential */
export async function DELETE(req: Request) {
  const auth = await requireSessionAccess('apikeys.manage');
  if ('error' in auth && auth.error) return auth.error;
  const { session } = auth;
  const actor = {
    userId: auth.userId,
    email: session.email,
    organizationId: auth.organizationId,
  };
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return fail(400, 'invalid', 'id required');

  const row = await prisma.apiCredential.findFirst({
    where: { id, organizationId: actor.organizationId },
    select: { id: true, revokedAt: true, name: true, createdById: true },
  });
  if (!row) return fail(404, 'not_found', 'Not found');
  if (!mayChangeKey(auth.access, actor.userId, row.createdById)) return forbidden();
  if (row.revokedAt) return NextResponse.json({ ok: true, revoked: true, already: true });

  await prisma.$transaction(async (tx) => {
    await tx.apiCredential.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    await tx.auditLog.create({
      data: auditInput(req, actor, 'org.keys.revoke', { credentialId: row.id, name: row.name }),
    });
  });
  return NextResponse.json({ ok: true, revoked: true });
}
