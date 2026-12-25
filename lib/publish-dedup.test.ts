/**
 * BUG-06: publish no-op when nothing changed since the last publication, and
 * public /cdn URLs (never the internal /api/cdn-files storage URL) in results.
 */
import { mkdtemp, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Any = Record<string, any>;

const state = {
  namespaces: [] as Any[],
  manifests: new Map<string, Any>(),
  catalogs: [] as Any[],
  events: 0,
  seq: 0,
};

function matches(m: Any, where: Any): boolean {
  if (where.projectId && m.projectId !== where.projectId) return false;
  if (where.version && m.version !== where.version) return false;
  if (where.variantSlug !== undefined && (m.variantSlug || '') !== where.variantSlug) return false;
  if (where.status && m.status !== where.status) return false;
  return true;
}

const fake: Any = {
  project: { findUnique: async () => ({ referenceLng: 'en' }) },
  namespace: { findMany: async () => state.namespaces },
  projectLanguage: {
    findMany: async () => [
      { projectId: 'p1', code: 'en', name: 'English' },
      { projectId: 'p1', code: 'nl', name: 'Nederlands' },
    ],
  },
  sourceRelease: { findUnique: async () => null },
  qualityIssue: { create: async () => ({}) },
  publicationManifest: {
    findUnique: async ({ where }: Any) => {
      for (const m of state.manifests.values()) {
        if (where.id && m.id === where.id) return { ...m, project: { referenceLng: 'en' } };
        if (where.idempotencyKey && m.idempotencyKey === where.idempotencyKey) return m;
      }
      return null;
    },
    findUniqueOrThrow: async ({ where }: Any) => {
      const m = state.manifests.get(where.id);
      if (!m) throw new Error('manifest not found');
      return m;
    },
    findFirst: async ({ where }: Any) => {
      const rows = [...state.manifests.values()].filter((m) => matches(m, where));
      return rows.length ? rows[rows.length - 1] : null;
    },
    findMany: async ({ where }: Any) =>
      [...state.manifests.values()].reverse().filter((m) => matches(m, where || {})),
    upsert: async ({ where, create }: Any) => {
      for (const m of state.manifests.values()) {
        if (m.idempotencyKey === where.idempotencyKey) return m;
      }
      const m = {
        id: 'm' + ++state.seq,
        variantSlug: '',
        ...create,
        entries: [],
        publishedAt: null,
        error: null,
        createdAt: new Date(),
      };
      state.manifests.set(m.id, m);
      return m;
    },
    update: async ({ where, data }: Any) => {
      const m = state.manifests.get(where.id)!;
      Object.assign(m, data);
      return m;
    },
  },
  publicationManifestEntry: {
    deleteMany: async ({ where }: Any) => {
      state.manifests.get(where.manifestId)!.entries = [];
      return { count: 0 };
    },
    createMany: async ({ data }: Any) => {
      for (const row of data) {
        state.manifests.get(row.manifestId)!.entries.push({ id: 'e' + ++state.seq, ...row });
      }
      return { count: data.length };
    },
    findMany: async ({ where }: Any) => {
      const out: Any[] = [];
      for (const m of state.manifests.values()) {
        if (where.manifestId.in.includes(m.id)) {
          for (const e of m.entries) out.push({ ...e, manifestId: m.id });
        }
      }
      return out;
    },
  },
  publishEvent: {
    create: async () => {
      state.events += 1;
      return {};
    },
  },
  publishedCatalog: {
    upsert: async ({ where, create, update }: Any) => {
      const k = where.projectId_version_variantSlug_languageCode_namespace;
      const hit = state.catalogs.find(
        (c) =>
          c.projectId === k.projectId &&
          c.version === k.version &&
          c.variantSlug === k.variantSlug &&
          c.languageCode === k.languageCode &&
          c.namespace === k.namespace,
      );
      if (hit) Object.assign(hit, update, { publishedAt: new Date() });
      else state.catalogs.push({ ...create, publishedAt: new Date() });
      return create;
    },
    findMany: async ({ where }: Any) =>
      state.catalogs.filter(
        (c) =>
          c.projectId === where.projectId &&
          (typeof where.version === 'string'
            ? c.version === where.version
            : !where.version || where.version.in.includes(c.version)) &&
          (where.variantSlug === undefined || c.variantSlug === where.variantSlug),
      ),
  },
  $transaction: async (fn: (tx: unknown) => unknown) => fn(fake),
};

vi.mock('@/lib/prisma', () => ({ default: fake }));
vi.mock('@/lib/quality', () => ({
  validateProject: async () => ({ ready: true, blocking: [], byCode: {} }),
}));
vi.mock('@/lib/webhooks', () => ({ dispatchWebhooks: async () => undefined }));
vi.mock('@/lib/notification-events', () => ({ notifyPublishFailed: async () => undefined }));
vi.mock('@/lib/outbox', () => ({
  enqueueOutbox: async (ev: Any) => ({ id: 'outbox:' + ev.payload.manifestId }),
  processOutboxEvent: async (id: string) => {
    const { materializeManifestArtifacts } = await import('@/lib/publish-manifest');
    await materializeManifestArtifacts(id.replace(/^outbox:/, ''));
    return { ok: true };
  },
}));

const pm = await import('@/lib/publish-manifest');
const audit = await import('@/lib/publish-audit');

function tr(keyId: string, languageCode: string, value: string): Any {
  return {
    id: 't-' + keyId + '-' + languageCode,
    keyId,
    languageCode,
    value,
    origin: 'human',
    contentStatus: 'active',
    currentRevisionId: 'r-' + keyId + '-' + languageCode,
    basedOnSourceRevisionId: null,
    approvedRevisionId: null,
  };
}
function setCopy(aEn: string) {
  state.namespaces = [
    {
      id: 'ns',
      projectId: 'p1',
      name: 'common',
      keys: [
        {
          id: 'ka',
          namespaceId: 'ns',
          identifier: 'a',
          translations: [tr('ka', 'en', aEn), tr('ka', 'nl', 'A-nl')],
        },
      ],
    },
  ];
}

let dataDir = '';
const savedEnv = { ...process.env };
beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'lx-bug06-'));
  process.env.CDN_STORAGE = 'fs';
  process.env.CDN_DATA_DIR = dataDir;
  process.env.INTERNAL_APP_URL = 'http://127.0.0.1:3000';
  delete process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.APP_URL;
  delete process.env.NEXT_PUBLIC_CDN_URL;
  delete process.env.CDN_URL;
});
afterAll(async () => {
  process.env = savedEnv;
  await rm(dataDir, { recursive: true, force: true });
});
beforeEach(() => {
  state.manifests = new Map();
  state.catalogs = [];
  state.events = 0;
  state.seq = 0;
  setCopy('A');
});

describe('BUG-06 publish dirty check', () => {
  it('skips a second identical publish (unchanged: true, same manifest, no new rows)', async () => {
    const first = await pm.publishWithManifest('p1', 'production');
    expect(first.status).toBe('published');
    expect(first.unchanged).toBeUndefined();
    const count = state.manifests.size;
    const events = state.events;

    const second = await pm.publishWithManifest('p1', 'production');
    expect(second.unchanged).toBe(true);
    expect(second.manifestId).toBe(first.manifestId);
    expect(second.version).toBe('production');
    expect(state.manifests.size).toBe(count);
    expect(state.events).toBe(events);
    expect(second.sampleUrls.length).toBeGreaterThan(0);
    for (const s of second.sampleUrls) {
      expect(s.hash).toContain('/cdn/p1/immutable/');
      expect(s.tag).not.toContain('/api/cdn-files');
      expect(s.hash).not.toContain('/api/cdn-files');
    }
  });

  it('creates a new manifest when content changed', async () => {
    const first = await pm.publishWithManifest('p1', 'production');
    setCopy('A changed');
    const second = await pm.publishWithManifest('p1', 'production');
    expect(second.unchanged).toBeUndefined();
    expect(second.manifestId).not.toBe(first.manifestId);
    expect(state.manifests.size).toBe(2);
  });

  it('force: true re-publishes identical content as a new manifest', async () => {
    const first = await pm.publishWithManifest('p1', 'production');
    const forced = await pm.publishWithManifest('p1', 'production', {}, undefined, {
      force: true,
    });
    expect(forced.unchanged).toBeUndefined();
    expect(forced.manifestId).not.toBe(first.manifestId);
    expect(state.manifests.size).toBe(2);
  });

  it('a different version tag is never treated as unchanged', async () => {
    await pm.publishWithManifest('p1', 'production');
    const other = await pm.publishWithManifest('p1', 'staging');
    expect(other.unchanged).toBeUndefined();
  });

  it('publish results expose public CDN URLs, not internal fs storage URLs', async () => {
    const res = await pm.publishWithManifest('p1', 'production');
    expect(res.sampleUrls.length).toBeGreaterThan(0);
    for (const s of res.sampleUrls) {
      expect(s.tag).toMatch(/\/cdn\/p1\/production\/(en|nl)\/common\.json$/);
      expect(s.hash).toMatch(/\/cdn\/p1\/immutable\/[0-9a-f]+\/(en|nl)\/common\.json$/);
      expect(JSON.stringify(s)).not.toContain('cdn-files');
      expect(JSON.stringify(s)).not.toContain('127.0.0.1');
    }
  });
});

describe('BUG-06 manifest CDN URLs', () => {
  it('lists public tag + immutable URLs per published manifest', async () => {
    await pm.publishWithManifest('p1', 'production');
    const list = await audit.listManifests('p1');
    expect(list).toHaveLength(1);
    const urls = list[0].cdnUrls;
    expect(urls.map((u) => `${u.language}/${u.namespace}`)).toEqual(['en/common', 'nl/common']);
    const live = state.catalogs.find((c) => c.languageCode === 'en')!;
    expect(urls[0].tag).toBe('http://localhost:3000/cdn/p1/production/en/common.json');
    expect(urls[0].immutable).toBe(
      `http://localhost:3000/cdn/p1/immutable/${live.contentHash}/en/common.json`,
    );
    expect(JSON.stringify(urls)).not.toContain('cdn-files');
  });

  it('recomputes the hash from the snapshot for an older manifest', async () => {
    await pm.publishWithManifest('p1', 'production');
    setCopy('A v2');
    await pm.publishWithManifest('p1', 'production');
    const list = await audit.listManifests('p1');
    expect(list).toHaveLength(2);
    const older = list[1].cdnUrls.find((u) => u.language === 'en')!;
    const newer = list[0].cdnUrls.find((u) => u.language === 'en')!;
    expect(older.contentHash).not.toBe(newer.contentHash);
    const { hashJson } = await import('@/lib/cdn-storage');
    expect(older.contentHash).toBe(hashJson({ a: 'A' }));
  });

  it('manifestCdnUrls handles variant manifests and non-object catalog data', () => {
    const urls = pm.manifestCdnUrls(
      { projectId: 'p1', version: 'production', variantSlug: 'acme' },
      [
        { namespace: 'common', identifier: 'b', languageCode: 'en', value: 'B' },
        { namespace: 'common', identifier: 'a', languageCode: 'en', value: 'A' },
      ],
      [
        {
          version: 'production',
          variantSlug: 'acme',
          languageCode: 'en',
          namespace: 'common',
          data: null,
          contentHash: 'zzz',
        },
      ],
    );
    expect(urls[0].tag).toBe(
      'http://localhost:3000/cdn/p1/production/variants/acme/en/common.json',
    );
    expect(urls[0].immutable).toContain('/immutable/' + urls[0].contentHash + '/variants/acme/');
    expect(urls[0].contentHash).not.toBe('zzz');
    expect(pm.manifestCdnUrls({ projectId: 'p1', version: 'production' }, [], [])).toEqual([]);
  });

  it('entriesFingerprint is order independent', () => {
    const a = { keyId: 'k1', namespace: 'n', identifier: 'a', languageCode: 'en', valueHash: '1' };
    const b = { keyId: 'k2', namespace: 'n', identifier: 'b', languageCode: 'en', valueHash: '2' };
    expect(pm.entriesFingerprint([a, b])).toBe(pm.entriesFingerprint([b, a]));
    expect(pm.entriesFingerprint([a])).not.toBe(pm.entriesFingerprint([b]));
  });
});
