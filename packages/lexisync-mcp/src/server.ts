import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export type LexiSyncMcpContext = {
  orgId: string;
  scopes: string[];
  listProjects?: () => Promise<Array<{ id: string; name: string; referenceLng: string }>>;
  getProject?: (projectId: string) => Promise<any>;
  listCatalog?: (projectId: string, namespace?: string) => Promise<any>;
  getTranslations?: (
    projectId: string,
    namespace: string,
    keys?: string[],
    langs?: string[],
  ) => Promise<any>;
  setTranslation?: (
    projectId: string,
    namespace: string,
    identifier: string,
    lang: string,
    value: string,
    /** SR-06: optional open source release the key is added to (plus newer open releases). */
    release?: string,
  ) => Promise<any>;
  publish?: (
    projectId: string,
    version: string,
    langs?: string[],
    namespaces?: string[],
  ) => Promise<any>;
  getQualityStatus?: (projectId: string) => Promise<any>;
  listIssues?: (
    projectId: string,
    filters?: { status?: string; severity?: string; language?: string; limit?: number },
  ) => Promise<any>;
  triggerTranslate?: (
    projectId: string,
    opts: { mode?: string; targetLanguages?: string[]; namespace?: string },
  ) => Promise<any>;
  getJobStatus?: (projectId: string, jobId: string) => Promise<any>;
  /** SR-06: register a source release (POST /api/v1/projects/:id/releases semantics). */
  createRelease?: (
    projectId: string,
    input: {
      name: string;
      basedOn?: string;
      keys?: Array<string | { namespace: string; identifier: string }>;
      freezePrevious?: boolean;
    },
  ) => Promise<any>;
  /** SR-06: list source releases, newest first (GET /api/v1/projects/:id/releases). */
  listReleases?: (projectId: string) => Promise<any>;
  /** SR-06: freeze a source release and pin its values (POST .../releases/:name/freeze). */
  freezeRelease?: (projectId: string, name: string) => Promise<any>;
  /** VAR-07: list content variants of a project (GET /api/v1/projects/:id/variants). */
  listVariants?: (projectId: string, opts?: { includeArchived?: boolean }) => Promise<any>;
  /** VAR-07: preview or start an AI draft variant generation job (POST .../variants/:slug/generate). */
  generateVariantOverrides?: (
    projectId: string,
    slug: string,
    opts?: {
      languages?: string[];
      keyIds?: string[];
      skipExisting?: boolean;
      dryRun?: boolean;
    },
  ) => Promise<any>;
};

export function createLexiSyncMcpServer(ctx: LexiSyncMcpContext): McpServer {
  const server = new McpServer(
    { name: 'lexisync', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  server.tool('ping', 'Health check for the LexiSync MCP server.', {}, async () => ({
    content: [{ type: 'text', text: 'pong' }],
  }));

  const run = async (fn: () => Promise<any>) => {
    try {
      const data = await fn();
      return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
    } catch (e: any) {
      return {
        content: [
          { type: 'text' as const, text: JSON.stringify({ error: e?.message || String(e) }) },
        ],
        isError: true,
      };
    }
  };

  if (ctx.listProjects) {
    const fn = ctx.listProjects;
    server.tool(
      'list_projects',
      'List projects belonging to the authenticated organization.',
      {},
      async () => run(() => fn()),
    );
  }

  if (ctx.getProject) {
    const fn = ctx.getProject;
    server.tool(
      'get_project',
      'Get a single project.',
      { projectId: z.string() },
      async ({ projectId }) => run(() => fn(projectId)),
    );
  }

  if (ctx.listCatalog) {
    const fn = ctx.listCatalog;
    server.tool(
      'list_catalog',
      'List namespaces/keys for a project.',
      { projectId: z.string(), namespace: z.string().optional() },
      async ({ projectId, namespace }) => run(() => fn(projectId, namespace)),
    );
  }

  if (ctx.getTranslations) {
    const fn = ctx.getTranslations;
    server.tool(
      'get_translations',
      'Get translations for keys/languages.',
      {
        projectId: z.string(),
        namespace: z.string(),
        keys: z.array(z.string()).optional(),
        langs: z.array(z.string()).optional(),
      },
      async ({ projectId, namespace, keys, langs }) =>
        run(() => fn(projectId, namespace, keys, langs)),
    );
  }

  if (ctx.setTranslation) {
    const fn = ctx.setTranslation;
    server.tool(
      'set_translation',
      'Set a translation value (with revision).',
      {
        projectId: z.string(),
        namespace: z.string(),
        identifier: z.string(),
        lang: z.string(),
        value: z.string(),
        release: z
          .string()
          .optional()
          .describe('Optional open source release to add the key to (plus newer open releases).'),
      },
      async ({ projectId, namespace, identifier, lang, value, release }) =>
        run(() =>
          release === undefined
            ? fn(projectId, namespace, identifier, lang, value)
            : fn(projectId, namespace, identifier, lang, value, release),
        ),
    );
  }

  if (ctx.publish) {
    const fn = ctx.publish;
    server.tool(
      'publish',
      'Publish a version to CDN.',
      {
        projectId: z.string(),
        version: z.string(),
        langs: z.array(z.string()).optional(),
        namespaces: z.array(z.string()).optional(),
      },
      async ({ projectId, version, langs, namespaces }) =>
        run(() => fn(projectId, version, langs, namespaces)),
    );
  }

  if (ctx.getQualityStatus) {
    const fn = ctx.getQualityStatus;
    server.tool(
      'get_quality_status',
      'Get quality/readiness status for a project.',
      { projectId: z.string() },
      async ({ projectId }) => run(() => fn(projectId)),
    );
  }

  if (ctx.listIssues) {
    const fn = ctx.listIssues;
    server.tool(
      'list_issues',
      'List quality issues for a project.',
      {
        projectId: z.string(),
        status: z.string().optional(),
        severity: z.string().optional(),
        language: z.string().optional(),
        limit: z.number().optional(),
      },
      async ({ projectId, status, severity, language, limit }) =>
        run(() => fn(projectId, { status, severity, language, limit })),
    );
  }

  if (ctx.triggerTranslate) {
    const fn = ctx.triggerTranslate;
    server.tool(
      'trigger_translate',
      'Trigger translation for missing/stale keys.',
      {
        projectId: z.string(),
        mode: z.string().optional(),
        targetLanguages: z.array(z.string()).optional(),
        namespace: z.string().optional(),
      },
      async ({ projectId, mode, targetLanguages, namespace }) =>
        run(() => fn(projectId, { mode, targetLanguages, namespace })),
    );
  }

  if (ctx.getJobStatus) {
    const fn = ctx.getJobStatus;
    server.tool(
      'get_job_status',
      'Get status of a translation job.',
      { projectId: z.string(), jobId: z.string() },
      async ({ projectId, jobId }) => run(() => fn(projectId, jobId)),
    );
  }

  if (ctx.createRelease) {
    const fn = ctx.createRelease;
    server.tool(
      'create_release',
      'Register a source release (idempotent on name). By default freezes the previous open release.',
      {
        projectId: z.string(),
        name: z.string().describe('Release name / CDN version tag, e.g. 2.15.0'),
        basedOn: z.string().optional().describe('Copy the key manifest from this release.'),
        keys: z
          .array(z.union([z.string(), z.object({ namespace: z.string(), identifier: z.string() })]))
          .optional()
          .describe('Seed the key manifest from these key ids or { namespace, identifier }.'),
        freezePrevious: z
          .boolean()
          .optional()
          .describe('Freeze the previous open release (default true).'),
      },
      async ({ projectId, name, basedOn, keys, freezePrevious }) =>
        run(() =>
          fn(projectId, {
            name,
            ...(basedOn !== undefined ? { basedOn } : {}),
            ...(keys !== undefined ? { keys } : {}),
            ...(freezePrevious !== undefined ? { freezePrevious } : {}),
          }),
        ),
    );
  }

  if (ctx.listReleases) {
    const fn = ctx.listReleases;
    server.tool(
      'list_releases',
      'List source releases of a project (newest first).',
      { projectId: z.string() },
      async ({ projectId }) => run(() => fn(projectId)),
    );
  }

  if (ctx.freezeRelease) {
    const fn = ctx.freezeRelease;
    server.tool(
      'freeze_release',
      'Freeze a source release and pin its values (idempotent).',
      { projectId: z.string(), name: z.string().describe('Release name, e.g. 2.14.0') },
      async ({ projectId, name }) => run(() => fn(projectId, name)),
    );
  }

  if (ctx.listVariants) {
    const fn = ctx.listVariants;
    server.tool(
      'list_variants',
      'List content variants of a project (active by default).',
      {
        projectId: z.string(),
        includeArchived: z
          .boolean()
          .optional()
          .describe('Include archived variants (default false).'),
      },
      async ({ projectId, includeArchived }) =>
        run(() =>
          includeArchived === undefined ? fn(projectId) : fn(projectId, { includeArchived }),
        ),
    );
  }

  if (ctx.generateVariantOverrides) {
    const fn = ctx.generateVariantOverrides;
    server.tool(
      'generate_variant_overrides',
      'Find candidate keys or start an AI draft override generation job for a content variant (never modifies Base translations).',
      {
        projectId: z.string(),
        slug: z.string().describe('Content variant slug, e.g. tickets or acme.'),
        languages: z
          .array(z.string())
          .optional()
          .describe('Target language codes (default: all project languages).'),
        keyIds: z
          .array(z.string())
          .optional()
          .describe('Explicit key IDs to rewrite instead of glossary matching.'),
        skipExisting: z
          .boolean()
          .optional()
          .describe('Skip pairs that already have a non-stale override (default true).'),
        dryRun: z
          .boolean()
          .optional()
          .describe('Preview candidate keys without creating a job or calling AI.'),
      },
      async ({ projectId, slug, languages, keyIds, skipExisting, dryRun }) =>
        run(() =>
          fn(projectId, slug, {
            ...(languages !== undefined ? { languages } : {}),
            ...(keyIds !== undefined ? { keyIds } : {}),
            ...(skipExisting !== undefined ? { skipExisting } : {}),
            ...(dryRun !== undefined ? { dryRun } : {}),
          }),
        ),
    );
  }

  return server;
}
