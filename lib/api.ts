import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hashApiKey } from '@/lib/api-key-hash';
import { scopeAllows, type AuthScope } from '@/lib/api-scopes';
import type { ApiScope } from '@/lib/auth';
import { accessFor, accessForKey, mayDo, type Access } from '@/lib/access';
import type { Action } from '@/lib/permissions';

export type { AuthScope } from '@/lib/api-scopes';

export type ApiOrg = {
  id: string;
  name: string;
  slug: string;
  scope: 'read' | 'write';
  scopes: ApiScope[];
  legacyKey: boolean;
  /** The credential row, when this is a scoped key. Null for the legacy and public keys. */
  credentialId: string | null;
  /** What the credential may do: its creator's role and languages (P2-02). */
  access: Access;
};

export function apiOk<T>(data: T, init?: { status?: number; headers?: HeadersInit }) {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      ...init?.headers,
    },
  });
}

export function apiError(
  code: string,
  message: string,
  status = 400,
  extra?: Record<string, unknown>,
) {
  return NextResponse.json(
    { error: { code, message, ...extra } },
    {
      status,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      },
    },
  );
}

/** 403 for a credential whose scopes or creator's role do not allow the call (P2-02). */
export function apiForbidden(message = 'Your API key may not do this.') {
  return apiError('forbidden', message, 403);
}

/** Null when the credential may do `action` (in `language`); else the 403 to return. */
export function apiGate(org: ApiOrg, action: Action, language?: string): NextResponse | null {
  return mayDo(org, action, language)
    ? null
    : apiForbidden(
        language ? 'Your API key may not do this in language ' + language + '.' : undefined,
      );
}

/**
 * The role check alone, for writes where the scope was already checked per language: may the
 * member behind this credential do `action` (in `language`)?
 */
export function apiRoleGate(org: ApiOrg, action: Action, language?: string): NextResponse | null {
  return org.access.can(action, language)
    ? null
    : apiForbidden(
        language ? 'Your API key may not do this in language ' + language + '.' : undefined,
      );
}

/** Like apiGate, for calls that touch every language: not for translators and reviewers. */
export function apiGateAll(org: ApiOrg, action: Action): NextResponse | null {
  return mayDo(org, action) && org.access.canAll(action)
    ? null
    : apiForbidden('Your API key may not do this in every language.');
}

export function corsPreflight() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Max-Age': '86400',
    },
  });
}

function extractApiKey(req: Request): string | null {
  const header = req.headers.get('x-api-key');
  if (header?.trim()) return header.trim();
  const auth = req.headers.get('authorization');
  if (!auth) return null;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || null;
}

/** Secret key (sk_) = write+read. Public key (pub_) = read-only. Scoped credentials supported. */
export async function authenticateRequest(
  req: Request,
  need: AuthScope = 'read',
  /** P2-02: what the call does, checked against the credential's scopes and its creator's role. */
  action?: Action,
): Promise<{ org: ApiOrg } | { error: NextResponse }> {
  const key = extractApiKey(req);
  if (!key) {
    return {
      error: apiError(
        'unauthorized',
        'Missing API key. Pass x-api-key or Authorization: Bearer <key>.',
        401,
      ),
    };
  }

  const { getOrganizationByKey } = await import('@/lib/auth');

  const scoped = await getOrganizationByKey(key);
  if (scoped) {
    const writeOk = scopeAllows('write', scoped.scopes, scoped.legacyKey);

    if (!scopeAllows(need, scoped.scopes, scoped.legacyKey)) {
      return {
        error: apiError('forbidden', `API key lacks required scope: ${need}.`, 403),
      };
    }
    const orgRow = await prisma.organization.findUnique({ where: { id: scoped.id } });
    const org: ApiOrg = {
      id: scoped.id,
      name: scoped.name,
      slug: scoped.slug,
      scope: writeOk ? 'write' : 'read',
      scopes: scoped.scopes,
      legacyKey: scoped.legacyKey,
      credentialId: scoped.credentialId,
      access: accessForKey(scoped),
    };
    if (action && !mayDo(org, action)) return { error: apiForbidden() };
    return { org };
  }

  const byPublic = await prisma.organization.findFirst({
    where: { publicApiKey: hashApiKey(key) },
  });
  if (byPublic) {
    if (!scopeAllows(need, ['read'])) {
      return {
        error: apiError(
          'forbidden',
          'Public API key is read-only. Use the secret key (sk_…) for writes.',
          403,
        ),
      };
    }
    return {
      org: {
        id: byPublic.id,
        name: byPublic.name,
        slug: byPublic.slug,
        scope: 'read',
        scopes: ['read'],
        legacyKey: false,
        credentialId: null,
        access: accessFor({ role: 'viewer' }),
      },
    };
  }

  return { error: apiError('unauthorized', 'Invalid API key.', 401) };
}

export async function requireProject(orgId: string, projectId: string) {
  return prisma.project.findFirst({
    where: { id: projectId, organizationId: orgId },
  });
}

export async function listProjectLanguages(projectId: string): Promise<string[]> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return [];

  const configured = await prisma.projectLanguage.findMany({
    where: { projectId },
    orderBy: { code: 'asc' },
  });
  if (configured.length) {
    return configured.map((l) => l.code);
  }

  // Infer from existing translations + reference
  const rows = await prisma.translation.findMany({
    where: { key: { namespace: { projectId } } },
    select: { languageCode: true },
    distinct: ['languageCode'],
  });
  const set = new Set<string>([project.referenceLng || 'en']);
  for (const r of rows) set.add(r.languageCode);
  return [...set].sort();
}
