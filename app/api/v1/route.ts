import { docsSiteUrl } from '@/lib/docs-redirects';
import { apiOk, corsPreflight } from '@/lib/api';

export const runtime = 'nodejs';

/** Machine-readable API map for LLM / automation clients. */
export async function GET() {
  const base = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  return apiOk({
    name: 'LexiSync API',
    version: 'v1',
    docs: docsSiteUrl('/api'),
    baseUrl: `${base}/api/v1`,
    auth: {
      header: 'x-api-key',
      also: 'Authorization: Bearer <key>',
      secretKey: 'sk_… — full read/write',
      publicKey: 'pub_… — read-only',
    },
    resources: {
      me: { method: 'GET', path: '/api/v1/me', auth: 'any key' },
      projects: {
        list: { method: 'GET', path: '/api/v1/projects', auth: 'any' },
        create: {
          method: 'POST',
          path: '/api/v1/projects',
          auth: 'secret',
          body: {
            name: 'string',
            description: 'string?',
            referenceLng: 'string?',
            languages: 'string[]?',
          },
        },
        get: { method: 'GET', path: '/api/v1/projects/{projectId}', auth: 'any' },
        update: { method: 'PATCH', path: '/api/v1/projects/{projectId}', auth: 'secret' },
        delete: { method: 'DELETE', path: '/api/v1/projects/{projectId}', auth: 'secret' },
      },
      languages: {
        list: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/languages',
          auth: 'any',
          description: 'Supported languages for the project',
        },
        add: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/languages',
          auth: 'secret',
          body: { code: 'en', name: 'English?' },
        },
        remove: {
          method: 'DELETE',
          path: '/api/v1/projects/{projectId}/languages/{code}',
          auth: 'secret',
        },
      },
      namespaces: {
        list: { method: 'GET', path: '/api/v1/projects/{projectId}/namespaces', auth: 'any' },
        create: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/namespaces',
          auth: 'secret',
          body: { name: 'common' },
        },
        get: { method: 'GET', path: '/api/v1/projects/{projectId}/namespaces/{ns}', auth: 'any' },
        delete: {
          method: 'DELETE',
          path: '/api/v1/projects/{projectId}/namespaces/{ns}',
          auth: 'secret',
        },
      },
      keys: {
        list: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/keys?namespace=common',
          auth: 'any',
        },
        create: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/keys',
          auth: 'secret',
          body: 'See docs: namespace + keys array or objects with values',
        },
        delete: {
          method: 'DELETE',
          path: '/api/v1/projects/{projectId}/keys?namespace=common&identifier=hello',
          auth: 'secret',
        },
      },
      translations: {
        get: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/translations?namespace=common&language=en&version=latest',
          auth: 'any',
        },
        upsert: {
          method: 'PUT',
          path: '/api/v1/projects/{projectId}/translations',
          auth: 'secret',
          body: { namespace: 'common', languageCode: 'en', entries: { key: 'value' } },
        },
        missing: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/missing',
          auth: 'secret',
          body: { namespace: 'common', languageCode: 'en', keys: { key: 'fallback' } },
        },
      },
      download: {
        bundle: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/download?version=latest&format=nested',
          auth: 'any',
          description: 'Full catalog export for offline/AI pipelines',
        },
      },
      tasks: {
        listMine: {
          method: 'GET',
          path: '/api/v1/tasks?status=open',
          auth: 'any',
          description: 'Tasks the key may see, across projects',
        },
        list: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/tasks',
          auth: 'any',
        },
        create: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/tasks',
          auth: 'secret',
          body: {
            type: 'translate | review',
            languageCode: 'nl',
            assigneeId: 'user id',
            deadline: '2026-12-31T18:00:00.000Z',
            keyIds: ['key id'],
          },
        },
        get: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/tasks/{taskId}',
          auth: 'any',
        },
        close: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/tasks/{taskId}/close',
          auth: 'secret',
        },
      },
      tmx: {
        export: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/tmx',
          auth: 'read',
          description: 'TMX 1.4 for this project',
        },
        preview: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/tmx',
          auth: 'read',
          body: { content: '<tmx…>', mode: 'preview', conflict: 'skip' },
        },
        import: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/tmx',
          auth: 'source:write and project.manage',
          body: { content: '<tmx…>', mode: 'import', conflict: 'skip|overwrite' },
        },
      },
      glossaryFile: {
        export: {
          method: 'GET',
          path: '/api/v1/projects/{projectId}/glossary-file?format=csv|tbx',
          auth: 'read',
          description: 'Project glossary as CSV (default) or TBX',
        },
        preview: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/glossary-file',
          auth: 'read',
          body: { content: 'sourceTerm,…', format: 'csv|tbx', mode: 'preview', conflict: 'skip' },
        },
        import: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/glossary-file',
          auth: 'source:write and project.manage',
          body: {
            content: 'sourceTerm,…',
            format: 'csv|tbx',
            mode: 'import',
            conflict: 'skip|overwrite',
          },
        },
      },
      versions: {
        list: { method: 'GET', path: '/api/v1/projects/{projectId}/versions', auth: 'any' },
        publish: {
          method: 'POST',
          path: '/api/v1/projects/{projectId}/versions',
          auth: 'secret',
          body: { version: 'production', languages: ['en', 'nl'] },
        },
      },
      cdn: {
        get: {
          method: 'GET',
          path: '/api/cdn/{projectId}/{version}/{lng}/{ns}',
          auth: 'none',
          cache: 'immutable for published versions',
        },
      },
    },
    openapi: `${base}/api/v1/openapi.json`,
    notes: [
      'Stable JSON errors: { error: { code, message } }',
      'Working copy version is always "latest". Publish freezes a named version for CDN.',
      'CORS enabled. Prefer secret key server-side; public key for read-only clients.',
      'Built for humans, CLIs, and LLM/AI agents integrating translation workflows.',
    ],
  });
}

export async function OPTIONS() {
  return corsPreflight();
}
