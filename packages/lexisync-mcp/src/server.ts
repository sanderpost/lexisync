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
      },
      async ({ projectId, namespace, identifier, lang, value }) =>
        run(() => fn(projectId, namespace, identifier, lang, value)),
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

  return server;
}
