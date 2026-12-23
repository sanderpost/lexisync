import prisma from '@/lib/prisma';
import {
  authenticateRequest,
  apiRoleGate,
  apiOk,
  apiError,
  corsPreflight,
  requireProject,
} from '@/lib/api';
import { checkWriteBudget } from '@/lib/write-limits';
import { writeTranslationValue } from '@/lib/revisions';
import {
  hasKeyMetadata,
  keyMetadataOut,
  parseKeyMetadata,
  type KeyMetadata,
} from '@/lib/key-metadata';
import {
  assertOpenRelease,
  attachKeysToReleaseAndNewerOpen,
  optionalReleaseName,
  SourceReleaseError,
} from '@/lib/source-releases';
import { releaseErrorResponse, releaseFromRequest } from '@/lib/source-releases-http';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ projectId: string }> };

export async function OPTIONS() {
  return corsPreflight();
}

async function ensureNamespace(projectId: string, name: string) {
  return prisma.namespace.upsert({
    where: { projectId_name: { projectId, name } },
    create: { projectId, name },
    update: {},
  });
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'read');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const namespace = searchParams.get('namespace') || undefined;
  const q = searchParams.get('q') || undefined;
  const limit = Math.min(Number(searchParams.get('limit') || 500), 2000);
  const offset = Math.max(Number(searchParams.get('offset') || 0), 0);

  const keys = await prisma.key.findMany({
    where: {
      namespace: {
        projectId,
        ...(namespace ? { name: namespace } : {}),
      },
      ...(q
        ? {
            OR: [
              { identifier: { contains: q } },
              { translations: { some: { value: { contains: q } } } },
            ],
          }
        : {}),
    },
    include: {
      namespace: { select: { name: true } },
      translations: true,
    },
    orderBy: { identifier: 'asc' },
    take: limit,
    skip: offset,
  });
  // Slice E — additive `total` count + `hasMore` flag for offset/limit
  // pagination. Keeps the existing offset/limit contract; clients can now
  // tell there's another page without a round-trip probe.
  const total = await prisma.key.count({
    where: {
      namespace: {
        projectId,
        ...(namespace ? { name: namespace } : {}),
      },
      ...(q
        ? {
            OR: [
              { identifier: { contains: q } },
              { translations: { some: { value: { contains: q } } } },
            ],
          }
        : {}),
    },
  });
  const hasMore = offset + keys.length < total;

  return apiOk({
    projectId,
    namespace: namespace || null,
    count: keys.length,
    offset,
    limit,
    total,
    hasMore,
    keys: keys.map((k) => ({
      identifier: k.identifier,
      namespace: k.namespace.name,
      ...keyMetadataOut(k),
      translations: Object.fromEntries(k.translations.map((t) => [t.languageCode, t.value])),
      updatedAt: k.updatedAt.toISOString(),
    })),
  });
}

export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  let body: {
    namespace?: string;
    keys?: Array<
      | string
      | {
          identifier: string;
          value?: string;
          languageCode?: string;
          // Optional key metadata (Editor v2 ED-7).
          description?: string | null;
          maxLength?: number | null;
          tags?: string[] | null;
        }
    >;
    release?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('invalid_json', 'Body must be JSON');
  }

  const namespace = body.namespace?.trim() || 'common';
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    return apiError('validation_error', 'keys must be a non-empty array of strings or objects');
  }

  const metaByIdentifier = new Map<string, KeyMetadata>();
  for (const item of body.keys) {
    if (typeof item !== 'object' || item === null || !item.identifier?.trim()) continue;
    const meta = parseKeyMetadata({
      description: item.description,
      maxLength: item.maxLength,
      tags: item.tags,
    });
    if (!meta.ok) return apiError('validation_error', `${item.identifier}: ${meta.error}`);
    if (hasKeyMetadata(meta.value)) metaByIdentifier.set(item.identifier.trim(), meta.value);
  }

  // SR-03: optional release targeting (body `release` or `?release=`). Validate before mutating.
  let release: string | undefined;
  try {
    release = optionalReleaseName(
      releaseFromRequest(req, body as unknown as Record<string, unknown>),
    );
    if (release) await assertOpenRelease(projectId, release);
  } catch (e) {
    if (e instanceof SourceReleaseError) return releaseErrorResponse(e);
    throw e;
  }

  const ns = await ensureNamespace(projectId, namespace);
  const normalized = body.keys
    .map((item) => {
      const identifier = typeof item === 'string' ? item : item.identifier;
      if (!identifier?.trim()) return null;
      return {
        identifier: identifier.trim(),
        value:
          typeof item === 'object' && item.value !== undefined ? String(item.value) : undefined,
        languageCode:
          typeof item === 'object'
            ? (item.languageCode || project.referenceLng).toLowerCase()
            : project.referenceLng,
      };
    })
    .filter(Boolean) as Array<{ identifier: string; value?: string; languageCode: string }>;
  const valueLanguages = normalized
    .filter((item) => item.value !== undefined)
    .map((item) => item.languageCode);
  const preciseNeed =
    valueLanguages.length === 0
      ? 'write'
      : valueLanguages.some((lng) => lng === project.referenceLng)
        ? 'source:write'
        : 'translation:write';
  const preciseAuth = await authenticateRequest(req, preciseNeed);
  if ('error' in preciseAuth) return preciseAuth.error;

  const ids = normalized.map((n) => n.identifier);
  const existing = await prisma.key.findMany({
    where: { namespaceId: ns.id, identifier: { in: ids } },
    select: { identifier: true },
  });
  const existingSet = new Set(existing.map((k) => k.identifier));
  const newKeyCount = ids.filter((id) => !existingSet.has(id)).length;
  const values = normalized.filter((n) => n.value !== undefined).map((n) => n.value as string);

  // Making keys or editing their metadata is for whoever may edit keys; values per language (P2-02).
  if (newKeyCount > 0 || metaByIdentifier.size > 0) {
    const keyDenied = apiRoleGate(preciseAuth.org, 'keys.write');
    if (keyDenied) return keyDenied;
  }
  for (const lng of new Set(valueLanguages)) {
    const valueDenied =
      lng === project.referenceLng
        ? apiRoleGate(preciseAuth.org, 'keys.write')
        : apiRoleGate(preciseAuth.org, 'translate', lng);
    if (valueDenied) return valueDenied;
  }

  const budget = await checkWriteBudget({
    orgId: auth.org.id,
    newKeyCount,
    values,
  });
  if (budget) return apiError(budget.code, budget.message, budget.status);

  let created = 0;
  let updated = 0;
  const keyIds: string[] = [];

  for (const item of normalized) {
    const existingKey = existingSet.has(item.identifier);
    const meta = metaByIdentifier.get(item.identifier);
    let key =
      (await prisma.key.findUnique({
        where: { namespaceId_identifier: { namespaceId: ns.id, identifier: item.identifier } },
      })) ||
      (await prisma.key.create({
        data: { namespaceId: ns.id, identifier: item.identifier, ...meta },
      }));
    if (existingKey && meta) {
      key = await prisma.key.update({ where: { id: key.id }, data: meta });
    }
    if (existingKey) updated += 1;
    else {
      created += 1;
      existingSet.add(item.identifier);
    }
    keyIds.push(key.id);

    if (item.value !== undefined) {
      await writeTranslationValue({
        projectId,
        keyId: key.id,
        languageCode: item.languageCode,
        value: item.value,
        origin: 'sync',
        referenceLng: project.referenceLng,
        actor: { userId: null, email: null },
      });
    }
  }

  if (release) {
    try {
      const attached = await attachKeysToReleaseAndNewerOpen(projectId, release, keyIds);
      return apiOk(
        {
          ok: true,
          namespace,
          created,
          updated,
          total: created + updated,
          release,
          releaseTargets: attached.releases,
        },
        { status: 201 },
      );
    } catch (e) {
      if (e instanceof SourceReleaseError) return releaseErrorResponse(e);
      throw e;
    }
  }

  return apiOk(
    { ok: true, namespace, created, updated, total: created + updated },
    { status: 201 },
  );
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateRequest(req, 'write', 'keys.write');
  if ('error' in auth) return auth.error;
  const { projectId } = await ctx.params;
  const project = await requireProject(auth.org.id, projectId);
  if (!project) return apiError('not_found', 'Project not found', 404);

  const { searchParams } = new URL(req.url);
  const namespace = searchParams.get('namespace');
  const identifier = searchParams.get('identifier');
  if (!namespace || !identifier) {
    return apiError('validation_error', 'namespace and identifier query params required');
  }

  const ns = await prisma.namespace.findFirst({ where: { projectId, name: namespace } });
  if (!ns) return apiError('not_found', 'Namespace not found', 404);

  await prisma.key.deleteMany({
    where: { namespaceId: ns.id, identifier },
  });

  return apiOk({ ok: true, deleted: identifier });
}
