import prisma from '@/lib/prisma';
import { authenticateRequest, apiOk, apiError, corsPreflight, requireProject } from '@/lib/api';
import { publishWithAudit } from '@/lib/publish-audit';
import { releaseErrorResponse } from '@/lib/source-releases-http';
import { variantErrorResponse } from '@/lib/variants-http';
import { VariantError } from '@/lib/variants';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const rows = await prisma.publishedCatalog.findMany({
    where: { projectId, variantSlug: '' },
    select: { version: true, languageCode: true, namespace: true, publishedAt: true },
    orderBy: { publishedAt: 'desc' },
  });

  const byVersion = new Map<
    string,
    { version: string; publishedAt: string; languages: Set<string>; namespaces: Set<string> }
  >();
  for (const r of rows) {
    let v = byVersion.get(r.version);
    if (!v) {
      v = {
        version: r.version,
        publishedAt: r.publishedAt.toISOString(),
        languages: new Set(),
        namespaces: new Set(),
      };
      byVersion.set(r.version, v);
    }
    v.languages.add(r.languageCode);
    v.namespaces.add(r.namespace);
  }

  return apiOk({
    projectId,
    versions: [...byVersion.values()].map((v) => ({
      version: v.version,
      publishedAt: v.publishedAt,
      languages: [...v.languages],
      namespaces: [...v.namespaces],
    })),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'publish');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    version?: string;
    languages?: string[];
    onlyApproved?: boolean;
    variants?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const version = body.version?.trim();
  if (!version) return apiError('validation_error', 'version is required');
  if (version === 'latest') {
    return apiError('validation_error', 'version "latest" is reserved for the working copy');
  }
  if (body.variants !== undefined && !Array.isArray(body.variants)) {
    return apiError('validation_error', 'variants must be an array of slugs');
  }

  let result;
  try {
    result = await publishWithAudit(
      projectId,
      version,
      { source: 'api', userEmail: null, userName: null, userId: null },
      body.languages,
      {
        onlyApproved: body.onlyApproved === true,
        variants: body.variants as string[] | undefined,
      },
    );
  } catch (e) {
    // VAR-03: unknown/archived variant slugs reject publishing with 404/400.
    if (e instanceof VariantError) return variantErrorResponse(e);
    // SR-04: archived source releases reject publishing with 409.
    return releaseErrorResponse(e);
  }
  return apiOk(
    {
      ok: true,
      projectId,
      ...result,
      note: 'Published full catalog snapshot (all namespaces × languages unless filtered).',
    },
    { status: 201 },
  );
}
