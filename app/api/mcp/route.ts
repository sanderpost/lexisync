import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { authenticateRequest } from '@/lib/api';
import { handleMcpHttpRequest } from '@/packages/lexisync-mcp/src/http';
import { publishProjectVersion } from '@/lib/catalog';
import { qualityStatusSummaryFast } from '@/lib/quality';
import {
  assertOpenRelease,
  attachKeysToReleaseAndNewerOpen,
  createOrEnsureRelease,
  freezeRelease,
  listReleases,
  optionalReleaseName,
  SourceReleaseError,
} from '@/lib/source-releases';
import { listVariants, VariantError } from '@/lib/variants';
import { createVariantGenerateJob, findVariantCandidateKeysBySlug } from '@/lib/variant-ai';
import { rateLimit } from '@/lib/rate-limit';

/** SR-06: surface SourceReleaseError code + HTTP status in the MCP error message. */
/** VAR-07: surface VariantError code + HTTP status in the MCP error message. */
function variantError(err: unknown): never {
  if (err instanceof VariantError) {
    throw new Error(err.code + ' (' + err.status + '): ' + err.message);
  }
  throw err;
}

function releaseError(err: unknown): never {
  if (err instanceof SourceReleaseError) {
    throw new Error(err.code + ' (' + err.status + '): ' + err.message);
  }
  throw err;
}

async function requireOrgProject(orgId: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: orgId },
  });
  if (!project) throw new Error('project_not_found');
  return project;
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(req: NextRequest) {
  const auth = await authenticateRequest(req, 'mcp');
  if ('error' in auth) return auth.error;
  const orgId = auth.org.id;

  return handleMcpHttpRequest(req, {
    orgId,
    scopes: auth.org.scopes,
    listProjects: async () => {
      const projects = await prisma.project.findMany({
        where: { organizationId: orgId },
        select: { id: true, name: true, referenceLng: true },
        orderBy: { createdAt: 'desc' },
      });
      return projects;
    },
    getProject: async (projectId) => {
      return prisma.project.findFirst({ where: { id: projectId, organizationId: orgId } });
    },
    listCatalog: async (projectId, namespace) => {
      const namespaces = await prisma.namespace.findMany({
        where: { projectId, ...(namespace ? { name: namespace } : {}) },
        include: { keys: { select: { id: true, identifier: true } } },
      });
      return namespaces.map((n) => ({ name: n.name, keys: n.keys.map((k) => k.identifier) }));
    },
    getTranslations: async (projectId, nsName, keys, langs) => {
      const ns = await prisma.namespace.findFirst({ where: { projectId, name: nsName } });
      if (!ns) return {};
      const rows = await prisma.translation.findMany({
        where: {
          key: { namespaceId: ns.id },
          ...(langs?.length ? { languageCode: { in: langs } } : {}),
        },
        include: { key: true },
      });
      const out: Record<string, Record<string, string>> = {};
      for (const r of rows) {
        if (keys && !keys.includes(r.key.identifier)) continue;
        out[r.key.identifier] = out[r.key.identifier] || {};
        out[r.key.identifier][r.languageCode] = r.value;
      }
      return out;
    },
    setTranslation: async (projectId, nsName, identifier, lang, value, releaseParam) => {
      // P2-02: the key acts as the member who made it: their languages and role.
      if (!auth.org.access.can('translate', lang)) throw new Error('forbidden');
      // SR-06: optional release targeting, same rules as the SR-03 push endpoints.
      let release: string | undefined;
      if (releaseParam !== undefined) {
        await requireOrgProject(orgId, projectId);
        try {
          release = optionalReleaseName(releaseParam);
          if (release) await assertOpenRelease(projectId, release);
        } catch (e) {
          releaseError(e);
        }
      }
      const ns = await prisma.namespace.findFirst({ where: { projectId, name: nsName } });
      if (!ns) throw new Error('namespace_not_found');
      const key = await prisma.key.findFirst({ where: { namespaceId: ns.id, identifier } });
      if (!key) throw new Error('key_not_found');
      // VAR-06: capture the previous Base value to detect real changes.
      const previous = await prisma.translation.findUnique({
        where: { keyId_languageCode: { keyId: key.id, languageCode: lang } },
        select: { value: true },
      });
      const row = await prisma.translation.upsert({
        where: { keyId_languageCode: { keyId: key.id, languageCode: lang } },
        update: { value },
        create: { keyId: key.id, languageCode: lang, value },
      });
      if (previous && previous.value !== value) {
        const project = await prisma.project.findUnique({
          where: { id: projectId },
          select: { referenceLng: true },
        });
        const { markVariantOverridesStaleOnBaseEdit } = await import('@/lib/variant-quality');
        await markVariantOverridesStaleOnBaseEdit(prisma, {
          projectId,
          keyId: key.id,
          languageCode: lang,
          isSourceLanguage: lang === (project?.referenceLng || 'en'),
        });
      }
      if (release) {
        try {
          const attached = await attachKeysToReleaseAndNewerOpen(projectId, release, [key.id]);
          return { ...row, release, releaseTargets: attached.releases };
        } catch (e) {
          releaseError(e);
        }
      }
      return row;
    },
    publish: async (projectId, version, langs) => {
      if (!auth.org.access.can('publish')) throw new Error('forbidden');
      return publishProjectVersion(projectId, version, langs);
    },
    getQualityStatus: async (projectId) => {
      return qualityStatusSummaryFast(projectId);
    },
    listIssues: async (projectId, filters) => {
      // Reuse quality validation? Return empty list placeholder
      return { issues: [], filters };
    },
    triggerTranslate: async (projectId, opts) => {
      return { status: 'not_implemented', projectId, opts };
    },
    getJobStatus: async (projectId, jobId) => {
      const job = await prisma.translateJob.findFirst({ where: { id: jobId, projectId } });
      return job;
    },
    // SR-06: source releases. Same permission as the v1 release write routes (publish).
    createRelease: async (projectId, input) => {
      if (!auth.org.access.can('publish')) throw new Error('forbidden');
      await requireOrgProject(orgId, projectId);
      try {
        const result = await createOrEnsureRelease({
          projectId,
          name: input.name,
          basedOn: input.basedOn ?? null,
          keys: input.keys,
          freezePrevious: input.freezePrevious,
          createdBy: 'mcp',
        });
        return { projectId, ...result };
      } catch (e) {
        releaseError(e);
      }
    },
    listReleases: async (projectId) => {
      await requireOrgProject(orgId, projectId);
      const releases = await listReleases(projectId);
      return { projectId, releases };
    },
    freezeRelease: async (projectId, name) => {
      if (!auth.org.access.can('publish')) throw new Error('forbidden');
      await requireOrgProject(orgId, projectId);
      try {
        const result = await freezeRelease(projectId, name);
        return { projectId, ...result };
      } catch (e) {
        releaseError(e);
      }
    },
    // VAR-07: Content variants.
    listVariants: async (projectId, opts) => {
      await requireOrgProject(orgId, projectId);
      const variants = await listVariants(projectId, {
        includeArchived: opts?.includeArchived === true,
      });
      return { projectId, variants };
    },
    generateVariantOverrides: async (projectId, slug, opts) => {
      if (!auth.org.access.can('translate') || !auth.org.access.canAll('translate')) {
        throw new Error('forbidden');
      }
      await requireOrgProject(orgId, projectId);
      if (!(await rateLimit({ key: 'jobs:' + orgId, limit: 60, windowMs: 3_600_000 })).ok) {
        throw new Error('rate_limited');
      }
      try {
        if (opts?.dryRun) {
          const preview = await findVariantCandidateKeysBySlug(projectId, slug, {
            languages: opts.languages,
            keyIds: opts.keyIds,
            skipExisting: opts.skipExisting,
          });
          return {
            dryRun: true,
            projectId,
            variantId: preview.variantId,
            variantSlug: preview.variantSlug,
            languages: preview.languages,
            totalKeys: preview.totalKeys,
            totalPairs: preview.totalPairs,
            candidates: preview.candidates,
          };
        }
        const out = await createVariantGenerateJob({
          organizationId: orgId,
          projectId,
          slug,
          languages: opts?.languages,
          keyIds: opts?.keyIds,
          skipExisting: opts?.skipExisting,
          trigger: 'api',
          idempotencyKey: 'mcp-variant-generate:' + projectId + ':' + slug + ':' + Date.now(),
        });
        return {
          jobId: out.jobId,
          status: out.status,
          itemCount: out.itemCount,
          targetLanguages: out.targetLanguages,
          variantId: out.variantId,
          variantSlug: out.variantSlug,
          reused: out.reused,
        };
      } catch (e) {
        variantError(e);
      }
    },
  });
}

export { handle as GET, handle as POST, handle as DELETE };
