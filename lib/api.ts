import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { scopeAllows, type AuthScope } from '@/lib/api-scopes';
import type { ApiScope } from '@/lib/auth';

export type { AuthScope } from '@/lib/api-scopes';

export type ApiOrg = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  scope: 'read' | 'write';
  scopes: ApiScope[];
  legacyKey: boolean;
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
  const { effectivePlanId } = await import('@/lib/billing');

  const scoped = await getOrganizationByKey(key);
  if (scoped) {
    const writeOk = scopeAllows('write', scoped.scopes, scoped.legacyKey);

    if (!scopeAllows(need, scoped.scopes, scoped.legacyKey)) {
      return {
        error: apiError('forbidden', `API key lacks required scope: ${need}.`, 403),
      };
    }
    const orgRow = await prisma.organization.findUnique({ where: { id: scoped.id } });
    return {
      org: {
        id: scoped.id,
        name: scoped.name,
        slug: scoped.slug,
        plan: orgRow ? effectivePlanId(orgRow) : scoped.plan,
        scope: writeOk ? 'write' : 'read',
        scopes: scoped.scopes,
        legacyKey: scoped.legacyKey,
      },
    };
  }

  const byPublic = await prisma.organization.findFirst({ where: { publicApiKey: key } });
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
        plan: effectivePlanId(byPublic),
        scope: 'read',
        scopes: ['read'],
        legacyKey: false,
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
