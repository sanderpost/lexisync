/**
 * SR-04: release-scoped publishWithManifest (in-memory Prisma fake, runs in CI).
 * The real-Postgres counterpart lives in lib/publish-release.pg.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Any = Record<string, any>;

const state = {
  releases: [] as Any[],
  releaseKeys: [] as Any[],
  pins: [] as Any[],
  namespaces: [] as Any[],
  manifests: new Map<string, Any>(),
  catalogs: [] as Any[],
  seq: 0,
};
const hooks: { event: string; payload: Any }[] = [];
const gate = { blocking: [] as Any[] };

const fake: Any = {
  project: {
    findUnique: async () => ({ referenceLng: 'en' }),
    findUniqueOrThrow: async () => ({ referenceLng: 'en' }),
  },
  namespace: { findMany: async () => state.namespaces },
  projectLanguage: {
    findMany: async () => [
      { projectId: 'p1', code: 'en', name: 'English' },
      { projectId: 'p1', code: 'nl', name: 'Nederlands' },
    ],
  },
  sourceRelease: {
    findUnique: async ({ where }: Any) => {
      const { projectId, name } = where.projectId_name;
      return state.releases.find((r) => r.projectId === projectId && r.name === name) ?? null;
    },
  },
  sourceReleaseKey: {
    findMany: async ({ where }: Any) =>
      state.releaseKeys.filter((k) => k.releaseId === where.releaseId),
  },
  sourceReleasePin: {
    findMany: async ({ where }: Any) =>
      state.pins.filter(
        (p) =>
          p.releaseId === where.releaseId &&
          (!where.languageCode?.in || where.languageCode.in.includes(p.languageCode)),
      ),
  },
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
    upsert: async ({ where, create }: Any) => {
      for (const m of state.manifests.values()) {
        if (m.idempotencyKey === where.idempotencyKey) return m;
      }
      const m = { id: 'm' + ++state.seq, ...create, entries: [], publishedAt: null, error: null };
      state.manifests.set(m.id, m);
      return m;
    },
    create: async ({ data }: Any) => {
      const { entries, ...rest } = data;
      const m = {
        id: 'm' + ++state.seq,
        ...rest,
        entries: (entries?.create ?? []).map((e: Any) => ({ ...e })),
        publishedAt: null,
        error: null,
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
      for (const row of data) state.manifests.get(row.manifestId)!.entries.push({ ...row });
      return { count: data.length };
    },
  },
  publishEvent: { create: async () => ({}) },
  publishedCatalog: {
    upsert: async ({ where, create, update }: Any) => {
      const k = where.projectId_version_variantSlug_languageCode_namespace;
      const hit = state.catalogs.find(
        (c) =>
          c.projectId === k.projectId &&
          c.version === k.version &&
          c.languageCode === k.languageCode &&
          c.namespace === k.namespace,
      );
      if (hit) Object.assign(hit, update);
      else state.catalogs.push({ ...create });
      return create;
    },
    findMany: async () => [],
  },
  $transaction: async (fn: (tx: unknown) => unknown) => fn(fake),
};

vi.mock('@/lib/prisma', () => ({ default: fake }));
vi.mock('@/lib/cdn-storage', () => ({
  putCdnSlice: async () => ({ tagUrl: 't', hashUrl: 'h', contentHash: 'c', bytes: 1 }),
  putCdnLanguages: async () => ({ url: 'l' }),
}));
vi.mock('@/lib/quality', () => ({
  validateProject: async () => ({
    ready: gate.blocking.length === 0,
    blocking: gate.blocking,
    byCode: {},
  }),
}));
vi.mock('@/lib/webhooks', () => ({
  dispatchWebhooks: async (_p: string, event: string, payload: Any) => {
    hooks.push({ event, payload });
  },
}));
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
const { SourceReleaseError } = await import('@/lib/source-releases');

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
function k(id: string, identifier: string, translations: Any[]): Any {
  return { id, namespaceId: 'ns', identifier, translations };
}
function setWorkingCopy(keys: Any[]) {
  state.namespaces = [{ id: 'ns', projectId: 'p1', name: 'common', keys }];
}
function wc(aEn = 'A', bEn = 'B', extra: Any[] = []) {
  setWorkingCopy([
    k('ka', 'a', [tr('ka', 'en', aEn), tr('ka', 'nl', 'A-nl')]),
    k('kb', 'b', [tr('kb', 'en', bEn), tr('kb', 'nl', 'B-nl')]),
    ...extra,
  ]);
}

const entriesOf = (id: string) =>
  state.manifests
    .get(id)!
    .entries.map((e: Any) => e.identifier + '/' + e.languageCode + '=' + e.value)
    .sort();
const catalogOf = (version: string) => {
  const out: string[] = [];
  for (const c of state.catalogs.filter((c) => c.version === version)) {
    for (const [key, v] of Object.entries(c.data as Any))
      out.push(c.languageCode + '/' + key + '=' + v);
  }
  return out.sort();
};
const lastPublishHook = () => hooks.filter((h) => h.event === 'publish').at(-1)?.payload;

beforeEach(() => {
  state.releases = [
    { id: 'r214', projectId: 'p1', name: '2.14.0', status: 'frozen' },
    { id: 'r215', projectId: 'p1', name: '2.15.0', status: 'open' },
    { id: 'rOld', projectId: 'p1', name: '1.0.0', status: 'archived' },
  ];
  state.releaseKeys = [
    { releaseId: 'r214', keyId: 'ka' },
    { releaseId: 'r214', keyId: 'kb' },
    { releaseId: 'r215', keyId: 'ka' },
    { releaseId: 'rOld', keyId: 'ka' },
  ];
  state.pins = [
    {
      releaseId: 'r214',
      keyId: 'ka',
      languageCode: 'en',
      value: 'A',
      translationRevisionId: 'pin-a',
    },
    {
      releaseId: 'r214',
      keyId: 'ka',
      languageCode: 'nl',
      value: 'A-nl',
      translationRevisionId: null,
    },
    { releaseId: 'r214', keyId: 'kb', languageCode: 'en', value: 'B', translationRevisionId: null },
    {
      releaseId: 'r214',
      keyId: 'kb',
      languageCode: 'nl',
      value: 'B-nl',
      translationRevisionId: null,
    },
  ];
  state.manifests = new Map();
  state.catalogs = [];
  state.seq = 0;
  hooks.length = 0;
  gate.blocking = [];
  wc();
});

describe('SR-04 release-scoped publishWithManifest', () => {
  it('1. unregistered tag publishes the full working copy with releaseId null', async () => {
    const res = await pm.publishWithManifest('p1', 'production');
    expect(res.status).toBe('published');
    expect(res.releaseId).toBeNull();
    expect(state.manifests.get(res.manifestId)!.releaseId).toBeNull();
    expect(entriesOf(res.manifestId)).toEqual(['a/en=A', 'a/nl=A-nl', 'b/en=B', 'b/nl=B-nl']);
    expect(lastPublishHook()?.releaseId).toBeNull();
  });

  it('2. open release 2.15.0 publishes only its key manifest and stores releaseId', async () => {
    const res = await pm.publishWithManifest('p1', '2.15.0');
    expect(res.releaseId).toBe('r215');
    expect(state.manifests.get(res.manifestId)!.releaseId).toBe('r215');
    expect(state.manifests.get(res.manifestId)!.namespaces).toEqual(['common']);
    expect(entriesOf(res.manifestId)).toEqual(['a/en=A', 'a/nl=A-nl']);
    expect(catalogOf('2.15.0')).toEqual(['en/a=A', 'nl/a=A-nl']);
    expect(lastPublishHook()?.releaseId).toBe('r215');
  });

  it('2b. open release gate ignores blocking issues on keys outside the release', async () => {
    gate.blocking = [{ keyId: 'kb', code: 'empty_value', languageCode: 'nl', identifier: 'b' }];
    expect((await pm.publishWithManifest('p1', 'production')).status).toBe('blocked');
    expect((await pm.publishWithManifest('p1', '2.15.0')).status).toBe('published');
    gate.blocking = [{ keyId: 'ka', code: 'empty_value', languageCode: 'nl', identifier: 'a' }];
    expect(
      (await pm.publishWithManifest('p1', '2.15.0', {}, undefined, { idempotencyKey: 'gate-2' }))
        .status,
    ).toBe('blocked');
  });

  it('3. frozen 2.14.0 republish uses pins: no leakage from newer working-copy keys/edits', async () => {
    wc('A-215', 'B-215', [k('kc', 'c', [tr('kc', 'en', 'C-215'), tr('kc', 'nl', 'C-215-nl')])]);
    state.releaseKeys.push({ releaseId: 'r215', keyId: 'kc' });
    gate.blocking = [
      { keyId: 'ka', code: 'placeholder_mismatch', languageCode: 'en', identifier: 'a' },
    ];
    const res = await pm.publishWithManifest('p1', '2.14.0');
    expect(res.status).toBe('published');
    expect(res.releaseId).toBe('r214');
    expect(entriesOf(res.manifestId)).toEqual(['a/en=A', 'a/nl=A-nl', 'b/en=B', 'b/nl=B-nl']);
    expect(catalogOf('2.14.0')).toEqual(['en/a=A', 'en/b=B', 'nl/a=A-nl', 'nl/b=B-nl']);
    const a = state.manifests
      .get(res.manifestId)!
      .entries.find((e: Any) => e.keyId === 'ka' && e.languageCode === 'en');
    expect(a.translationRevisionId).toBe('pin-a');
  });

  it('4. hotfix pin on frozen 2.14.0 reaches its CDN on republish; 2.15.0 untouched', async () => {
    await pm.publishWithManifest('p1', '2.15.0');
    const before = catalogOf('2.15.0');
    const pin = state.pins.find((p) => p.keyId === 'kb' && p.languageCode === 'en')!;
    pin.value = 'B-hotfix';
    const res = await pm.publishWithManifest('p1', '2.14.0');
    expect(entriesOf(res.manifestId)).toEqual([
      'a/en=A',
      'a/nl=A-nl',
      'b/en=B-hotfix',
      'b/nl=B-nl',
    ]);
    expect(catalogOf('2.14.0')).toContain('en/b=B-hotfix');
    expect(catalogOf('2.15.0')).toEqual(before);
    const nl = await pm.publishWithManifest('p1', '2.14.0', {}, ['nl']);
    expect(entriesOf(nl.manifestId)).toEqual(['a/nl=A-nl', 'b/nl=B-nl']);
  });

  it('5. archived release rejects publish with 409 and creates no manifest', async () => {
    await expect(pm.publishWithManifest('p1', '1.0.0')).rejects.toMatchObject({
      status: 409,
      code: 'release_archived',
    });
    await expect(pm.publishWithManifest('p1', '1.0.0')).rejects.toBeInstanceOf(SourceReleaseError);
    expect(state.manifests.size).toBe(0);
  });

  it('6. rollback onto a release tag preserves releaseId; archived target is 409', async () => {
    const first = await pm.publishWithManifest('p1', '2.14.0');
    const rb = await pm.rollbackToManifest(first.manifestId, {}, '2.14.0');
    expect(rb.releaseId).toBe('r214');
    expect(state.manifests.get(rb.manifestId)!.releaseId).toBe('r214');
    expect(entriesOf(rb.manifestId)).toEqual(entriesOf(first.manifestId));

    const legacy = await pm.publishWithManifest('p1', 'production');
    expect((await pm.rollbackToManifest(legacy.manifestId)).releaseId).toBeNull();

    await expect(pm.rollbackToManifest(first.manifestId, {}, '1.0.0')).rejects.toMatchObject({
      status: 409,
    });
  });
});
