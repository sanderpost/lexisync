import { docsSiteUrl } from '@/lib/docs-redirects';
import { apiOk, corsPreflight } from '@/lib/api';

export const runtime = 'nodejs';

/** Minimal OpenAPI 3.1 document for AI tool-calling / SDK generation. */
export async function GET() {
  const base = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  const doc = {
    openapi: '3.1.0',
    info: {
      title: 'LexiSync API',
      version: '1.1.0',
      description:
        'API-first translation management (Locize-style). Working copy is version "latest"; publish freezes CDN catalogs. Auth via x-api-key or Bearer token. Secret keys (sk_) full access; public keys (pub_) read-only; scoped credentials: read, source:write, translation:write, publish. Value writes always create revisions (Phase 1).',
    },
    externalDocs: {
      description: 'LexiSync documentation',
      url: docsSiteUrl('/api'),
    },
    servers: [{ url: base }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'x-api-key' },
        BearerAuth: { type: 'http', scheme: 'bearer' },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
              },
              required: ['code', 'message'],
            },
          },
        },
        Language: {
          type: 'object',
          properties: {
            code: { type: 'string', example: 'nl' },
            name: { type: 'string', example: 'Dutch' },
            isSource: { type: 'boolean' },
          },
        },
      },
    },
    security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
    paths: {
      '/api/v1': {
        get: {
          summary: 'API discovery map',
          security: [],
          responses: { '200': { description: 'Resource map for agents' } },
        },
      },
      '/api/v1/me': {
        get: {
          summary: 'Validate API key / org identity',
          responses: { '200': { description: 'Org + scope' } },
        },
      },
      '/api/v1/members': {
        get: {
          summary: 'List members and pending invitations (organization secret key sk_ only)',
          responses: { '200': { description: 'members[], invitations[]' } },
        },
        post: {
          summary: 'Invite a member; returns the single-use link (valid 7 days)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: {
                    email: { type: 'string' },
                    role: {
                      type: 'string',
                      enum: [
                        'owner',
                        'admin',
                        'manager',
                        'developer',
                        'translator',
                        'reviewer',
                        'viewer',
                      ],
                      default: 'viewer',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'invitation, url, emailed' },
            '409': { description: 'already_member or member_limit (LIMIT_MAX_MEMBERS)' },
          },
        },
      },
      '/api/v1/members/{userId}': {
        patch: {
          summary: 'Change a member role',
          parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Updated role' },
            '409': { description: 'last_owner: the last owner cannot be demoted' },
          },
        },
        delete: {
          summary: 'Remove a member and revoke the API keys they created',
          parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Removed' },
            '409': { description: 'last_owner: the last owner cannot be removed' },
          },
        },
      },
      '/api/v1/invitations/{id}': {
        delete: {
          summary: 'Revoke a pending invitation',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Revoked' } },
        },
      },
      '/api/v1/projects': {
        get: { summary: 'List projects', responses: { '200': { description: 'projects[]' } } },
        post: {
          summary: 'Create project',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string' },
                    description: { type: 'string' },
                    referenceLng: { type: 'string', default: 'en' },
                    languages: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Created project' } },
        },
      },
      '/api/v1/projects/{projectId}': {
        get: {
          summary: 'Get project',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Project detail + links' } },
        },
        patch: {
          summary: 'Update project',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Updated' } },
        },
        delete: {
          summary: 'Delete project',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Deleted' } },
        },
      },
      '/api/v1/projects/{projectId}/languages': {
        get: {
          summary: 'List supported languages',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'languages[]' } },
        },
        post: {
          summary: 'Add supported language',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['code'],
                  properties: {
                    code: { type: 'string' },
                    name: { type: 'string' },
                    isSource: { type: 'boolean' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Language added' } },
        },
      },
      '/api/v1/projects/{projectId}/languages/{code}': {
        delete: {
          summary: 'Remove language from project',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'code', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Removed' } },
        },
      },
      '/api/v1/projects/{projectId}/namespaces': {
        get: {
          summary: 'List namespaces',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'namespaces[]' } },
        },
        post: {
          summary: 'Create namespace',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '201': { description: 'Created' } },
        },
      },
      '/api/v1/projects/{projectId}/namespaces/{ns}': {
        get: {
          summary: 'Get namespace keys + translations',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'ns', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Namespace detail' } },
        },
        delete: {
          summary: 'Delete namespace',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'ns', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Deleted' } },
        },
      },
      '/api/v1/projects/{projectId}/keys': {
        get: {
          summary: 'List/search keys',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'namespace', in: 'query', schema: { type: 'string' } },
            {
              name: 'q',
              in: 'query',
              schema: { type: 'string' },
              description: 'Search identifier or value',
            },
          ],
          responses: { '200': { description: 'keys[]' } },
        },
        post: {
          summary: 'Create keys (bulk)',
          description:
            'Key objects may include optional metadata: description (<= 1000 chars), maxLength (positive integer) and tags (<= 20 strings). Metadata is never published to the CDN.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '201': { description: 'Created' },
            '400': { description: 'Invalid key metadata' },
          },
        },
        delete: {
          summary: 'Delete key',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'namespace', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'identifier', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Deleted' } },
        },
      },
      '/api/v1/projects/{projectId}/translations': {
        get: {
          summary: 'Get translations map for namespace+language',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'namespace', in: 'query', schema: { type: 'string', default: 'common' } },
            { name: 'language', in: 'query', schema: { type: 'string' } },
            { name: 'version', in: 'query', schema: { type: 'string', default: 'latest' } },
          ],
          responses: { '200': { description: 'entries map' } },
        },
        put: {
          summary: 'Upsert translation entries (working copy)',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Upserted count' } },
        },
      },
      '/api/v1/projects/{projectId}/missing': {
        post: {
          summary: 'Register missing keys (saveMissing bulk)',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'created/skipped counts' } },
        },
      },
      '/api/v1/projects/{projectId}/download': {
        get: {
          summary: 'Download full multi-language catalog',
          description:
            'Primary bulk export for AI products and CI. format=nested|flat keeps the JSON catalog. Any lib/formats id (json-nested, yaml, po, xliff-1.2, xliff-2.0, android-xml, arb, strings, stringsdict, xcstrings, csv, xlsx) returns files[] plus warnings. version=latest|production, optional language/namespace filters.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'query', schema: { type: 'string', default: 'latest' } },
            {
              name: 'format',
              in: 'query',
              schema: {
                type: 'string',
                enum: [
                  'nested',
                  'flat',
                  'json-nested',
                  'json-flat',
                  'yaml',
                  'po',
                  'xliff-1.2',
                  'xliff-2.0',
                  'android-xml',
                  'arb',
                  'strings',
                  'stringsdict',
                  'xcstrings',
                  'csv',
                  'xlsx',
                ],
              },
            },
            { name: 'language', in: 'query', schema: { type: 'string' } },
            { name: 'namespace', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Full catalog bundle' } },
        },
      },
      '/api/v1/projects/{projectId}/versions': {
        get: {
          summary: 'List published versions',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'versions[]' } },
        },
        post: {
          summary: 'Publish working copy to named version',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['version'],
                  properties: {
                    version: { type: 'string', example: 'production' },
                    languages: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Published' } },
        },
      },

      '/api/v1/projects/{projectId}/jobs': {
        get: {
          summary: 'List translate jobs (Phase 3)',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'jobs[] with status counters' } },
        },
      },
      '/api/v1/projects/{projectId}/jobs/translate': {
        post: {
          summary: 'Start automated translate job',
          description:
            'Requires translation:write (or legacy sk_). Uses TM + glossary + style + provider. First segment runs inline; remainder via outbox/cron.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    type: {
                      type: 'string',
                      enum: ['auto', 'bulk', 'fill_missing', 'refresh_stale', 'suggest'],
                    },
                    languages: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Job created' },
            '403': { description: 'Missing scope or plan' },
            '429': { description: 'Rate limited' },
          },
        },
      },
      '/api/v1/projects/{projectId}/jobs/{jobId}': {
        get: {
          summary: 'Get translate job',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'jobId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Job + items' }, '404': { description: 'Not found' } },
        },
        post: {
          summary: 'Cancel job or retry quarantined items',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'jobId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['action'],
                  properties: {
                    action: { type: 'string', enum: ['cancel', 'retry_quarantined'] },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Updated' } },
        },
      },
      '/api/v1/projects/{projectId}/check': {
        post: {
          summary: 'Run quality checks (Phase 2)',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Validation report' } },
        },
      },
      '/api/v1/projects/{projectId}/tmx': {
        get: {
          summary: 'Export translation memory for this project as TMX 1.4',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'TMX 1.4 document' } },
        },
        post: {
          summary:
            'Preview or import TMX 1.4. Preview needs read. Import needs project.manage and source:write. One audit row per import.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['content'],
                  properties: {
                    content: { type: 'string', description: 'TMX 1.4 document, at most 20 MB' },
                    mode: { type: 'string', enum: ['preview', 'import'] },
                    conflict: { type: 'string', enum: ['skip', 'overwrite'] },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Counts of new, duplicate and conflict pairs' },
          },
        },
      },
      '/api/v1/projects/{projectId}/glossary-file': {
        get: {
          summary: 'Export the project glossary as CSV (default) or TBX (?format=tbx)',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['csv', 'tbx'] } },
          ],
          responses: { '200': { description: 'Glossary CSV or TBX document' } },
        },
        post: {
          summary:
            'Preview or import a glossary CSV or TBX file. Preview needs read. Import needs project.manage and source:write. One audit row per import.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['content'],
                  properties: {
                    content: { type: 'string', description: 'Glossary CSV or TBX, at most 20 MB' },
                    format: { type: 'string', enum: ['csv', 'tbx'] },
                    mode: { type: 'string', enum: ['preview', 'import'] },
                    conflict: { type: 'string', enum: ['skip', 'overwrite'] },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Counts of new, duplicate and conflict terms' },
          },
        },
      },
      '/api/v1/tasks': {
        get: {
          summary: 'List tasks the key may see (every task, or only those assigned to its creator)',
          parameters: [
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['open', 'closed'] },
            },
          ],
          responses: { '200': { description: 'tasks[] with progress' } },
        },
      },
      '/api/v1/projects/{projectId}/tasks': {
        get: {
          summary: 'List tasks in a project',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['open', 'closed'] },
            },
          ],
          responses: { '200': { description: 'tasks[] with progress' } },
        },
        post: {
          summary:
            'Create a task (keys × one language, translate or review, assignee, deadline). Needs tasks.manage and source:write.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['type', 'languageCode', 'assigneeId', 'deadline', 'keyIds'],
                  properties: {
                    type: { type: 'string', enum: ['translate', 'review'] },
                    languageCode: { type: 'string' },
                    assigneeId: { type: 'string' },
                    deadline: { type: 'string', format: 'date-time' },
                    keyIds: { type: 'array', items: { type: 'string' } },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Created task' },
            '400': { description: 'Validation error' },
            '403': { description: 'Key may not assign tasks' },
          },
        },
      },
      '/api/v1/projects/{projectId}/tasks/{taskId}': {
        get: {
          summary: 'Get one visible task, including its key ids and progress',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'taskId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Task' }, '404': { description: 'Not found' } },
        },
      },
      '/api/v1/projects/{projectId}/tasks/{taskId}/close': {
        post: {
          summary:
            'Close a task. tasks.manage with source:write closes any task; the assignee closes their own when the key may do the work.',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'taskId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Closed task' },
            '403': { description: 'Not allowed' },
            '404': { description: 'Not found (managers)' },
          },
        },
      },
      '/api/v1/projects/{projectId}/status': {
        get: {
          summary: 'Language readiness summary',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Per-language status' } },
        },
      },
      '/api/cdn/{projectId}/{version}/{lng}/{ns}': {
        get: {
          summary: 'Public CDN catalog slice (no auth)',
          security: [],
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'version', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'lng', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'ns', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Flat key→value JSON map' } },
        },
      },
    },
  };

  return apiOk(doc, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}

export async function OPTIONS() {
  return corsPreflight();
}
