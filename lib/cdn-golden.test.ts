/**
 * CDN byte-identical golden test (Editor v2 guard, ED-1/ED-7).
 *
 * Runs the real publish path (publishWithManifest → outbox →
 * materializeManifestArtifacts → putCdnSlice on the fs driver) and the
 * working-copy CDN path (buildWorkingNamespace → JSON body) against an
 * in-memory Prisma fake, then compares every written CDN file byte for byte
 * with the committed golden fixture.
 *
 * The fixture keys carry editor-only metadata (description, maxLength, tags)
 * that Editor v2 adds to Key. Those fields must never reach the CDN: if this
 * test fails, the 1.x CDN contract changed.
 */
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import golden from './__fixtures__/cdn-golden.json';

type Tr = {
  id: string;
  keyId: string;
  languageCode: string;
  value: string;
  origin: string;
  stale: boolean;
  reviewStatus: string;
  contentStatus: string;
  currentRevisionId: string | null;
  basedOnSourceRevisionId: string | null;
};

function tr(keyId: string, languageCode: string, value: string, extra: Partial<Tr> = {}): Tr {
  return {
    id: `t-${keyId}-${languageCode}`,
    keyId,
    languageCode,
    value,
    origin: 'human',
    stale: false,
    reviewStatus: 'approved',
    contentStatus: 'active',
    currentRevisionId: `r-${keyId}-${languageCode}`,
    basedOnSourceRevisionId: null,
    ...extra,
  };
}

function key(
  id: string,
  namespaceId: string,
  identifier: string,
  translations: Tr[],
  meta: { description?: string | null; maxLength?: number | null; tags?: string[] } = {},
) {
  return {
    id,
    namespaceId,
    identifier,
    // Editor v2 metadata (ED-7). Never part of the CDN payload.
    description: meta.description ?? null,
    maxLength: meta.maxLength ?? null,
    tags: meta.tags ?? [],
    translations,
  };
}

const NAMESPACES = [
  {
    id: 'ns-common',
    projectId: 'p1',
    name: 'common',
    keys: [
      key(
        'k1',
        'ns-common',
        'welcome.title',
        [
          tr('k1', 'en', 'Welcome, {{name}}!'),
          tr('k1', 'nl', 'Welkom, {{name}}!'),
          tr('k1', 'de', 'Willkommen, {{name}}!', { reviewStatus: 'unreviewed' }),
        ],
        { description: 'Begroeting op home', maxLength: 60, tags: ['nav'] },
      ),
      key(
        'k2',
        'ns-common',
        'cart.items_one',
        [tr('k2', 'en', '{{count}} item'), tr('k2', 'nl', '{{count}} artikel')],
        { description: 'Teller in winkelwagen', maxLength: 24 },
      ),
      key('k3', 'ns-common', 'cart.items_other', [
        tr('k3', 'en', '{{count}} items'),
        // No drafts in the golden data: since ED-P1 drafts are not published.
        tr('k3', 'nl', '{{count}} artikelen'),
      ]),
      key('k4', 'ns-common', 'emoji.thumbs', [
        tr('k4', 'en', 'Nice 👍🏽 café'),
        tr('k4', 'nl', '', { reviewStatus: 'unreviewed' }),
      ]),
      key('k5', 'ns-common', 'html.bold', [
        tr('k5', 'en', 'You have <b>new</b> messages\nand "quotes" \\ slashes'),
        tr('k5', 'de', 'Sie haben <b>neue</b> Nachrichten', { stale: true }),
      ]),
    ],
  },
  {
    id: 'ns-errors',
    projectId: 'p1',
    name: 'errors',
    keys: [
      key('k6', 'ns-errors', 'not_found', [
        tr('k6', 'en', 'Not found'),
        tr('k6', 'nl', 'Niet gevonden', { origin: 'ai' }),
      ]),
    ],
  },
];

const PROJECT_LANGUAGES = [
  { projectId: 'p1', code: 'en', name: 'English', isSource: true },
  { projectId: 'p1', code: 'nl', name: 'Nederlands', isSource: false },
  { projectId: 'p1', code: 'de', name: 'Deutsch', isSource: false },
];

type Manifest = Record<string, unknown> & {
  id: string;
  entries: Record<string, unknown>[];
};

const state = {
  manifests: new Map<string, Manifest>(),
  published: [] as Record<string, unknown>[],
};

function findManifest(where: { id?: string; idempotencyKey?: string }) {
  for (const m of state.manifests.values()) {
    if (where.id && m.id === where.id) return m;
    if (where.idempotencyKey && m.idempotencyKey === where.idempotencyKey) return m;
  }
  return null;
}

const fakePrisma = {
  project: {
    findUnique: async () => ({ referenceLng: 'en' }),
  },
  namespace: {
    findMany: async () => NAMESPACES,
    findFirst: async ({ where }: { where: { name: string } }) =>
      NAMESPACES.find((n) => n.name === where.name) ?? null,
  },
  projectLanguage: {
    findMany: async () => PROJECT_LANGUAGES,
  },
  translation: {
    findMany: async ({
      where,
    }: {
      where: { languageCode: string; key: { namespaceId: string } };
    }) => {
      const ns = NAMESPACES.find((n) => n.id === where.key.namespaceId);
      const out: (Tr & { key: unknown })[] = [];
      for (const k of ns?.keys ?? []) {
        for (const t of k.translations) {
          if (t.languageCode === where.languageCode) out.push({ ...t, key: k });
        }
      }
      return out;
    },
  },
  qualityIssue: { create: async () => ({}) },
  // SR-04: no registered source releases in the golden fixture (legacy publish path).
  sourceRelease: { findUnique: async () => null },
  publicationManifest: {
    findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
      const m = findManifest(where);
      return m ? { ...m, project: { referenceLng: 'en' } } : null;
    },
    findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
      const m = findManifest(where);
      if (!m) throw new Error('manifest not found');
      return m;
    },
    upsert: async ({ where, create }: { where: { idempotencyKey: string }; create: object }) => {
      const id = `m${state.manifests.size + 1}`;
      const m: Manifest = {
        id,
        ...create,
        idempotencyKey: where.idempotencyKey,
        entries: [],
        restoredFromId: null,
        publishedAt: null,
        error: null,
      };
      state.manifests.set(id, m);
      return m;
    },
    update: async ({ where, data }: { where: { id: string }; data: object }) => {
      const m = findManifest(where)!;
      Object.assign(m, data);
      return m;
    },
  },
  publicationManifestEntry: {
    deleteMany: async () => ({ count: 0 }),
    createMany: async ({ data }: { data: { manifestId: string }[] }) => {
      for (const row of data) findManifest({ id: row.manifestId })!.entries.push(row);
      return { count: data.length };
    },
  },
  publishEvent: { create: async () => ({}) },
  publishedCatalog: {
    upsert: async ({ create }: { create: Record<string, unknown> }) => {
      state.published.push(create);
      return create;
    },
    findMany: async () => [],
  },
  $transaction: async (fn: (tx: unknown) => unknown) => fn(fakePrisma),
};

vi.mock('@/lib/prisma', () => ({ default: fakePrisma }));
vi.mock('@/lib/quality', () => ({
  validateProject: async () => ({ ready: true, blocking: [], byCode: {} }),
}));
vi.mock('@/lib/webhooks', () => ({ dispatchWebhooks: async () => undefined }));
vi.mock('@/lib/outbox', () => ({
  enqueueOutbox: async (ev: { payload: { manifestId: string } }) => ({
    id: `outbox:${ev.payload.manifestId}`,
  }),
  processOutboxEvent: async (id: string) => {
    const { materializeManifestArtifacts } = await import('@/lib/publish-manifest');
    await materializeManifestArtifacts(id.replace(/^outbox:/, ''));
    return { ok: true };
  },
}));

async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const name of await readdir(dir)) {
    const full = path.join(dir, name);
    if ((await stat(full)).isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

// Regenerate only when the CDN contract is intentionally changed:
//   UPDATE_CDN_GOLDEN=1 npx vitest run lib/cdn-golden.test.ts
const UPDATE = process.env.UPDATE_CDN_GOLDEN === '1';
const GOLDEN_PATH = path.join(__dirname, '__fixtures__', 'cdn-golden.json');
const WORKING_SLICES = ['en/common', 'nl/common', 'de/common', 'en/errors', 'nl/errors'];

let dataDir = '';
const savedEnv = { ...process.env };

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'lx-cdn-golden-'));
  process.env.CDN_STORAGE = 'fs';
  process.env.CDN_DATA_DIR = dataDir;
  process.env.INTERNAL_APP_URL = 'http://127.0.0.1:3000';
});

afterAll(async () => {
  process.env = savedEnv;
  await rm(dataDir, { recursive: true, force: true });
});

describe('CDN JSON output is byte-identical to the 1.x golden fixture', () => {
  it('cdn golden: published slices (tag + immutable hash files) match byte for byte', async () => {
    const { publishWithManifest } = await import('@/lib/publish-manifest');
    const res = await publishWithManifest('p1', 'production', { userEmail: 'golden@test' });
    expect(res.status).toBe('published');

    const all = await listFiles(dataDir);
    const files = all.filter((f) => !f.endsWith('/_languages.json'));
    // The languages file embeds publishedAt; compare it with that one field pinned.
    const langFile = 'cdn/p1/production/_languages.json';
    expect(all).toContain(langFile);
    const langBody = (await readFile(path.join(dataDir, langFile), 'utf8')).replace(
      /"publishedAt":"[^"]+"/,
      '"publishedAt":"<publishedAt>"',
    );
    if (UPDATE) {
      const published: Record<string, string> = { [langFile]: langBody };
      for (const f of files) published[f] = await readFile(path.join(dataDir, f), 'utf8');
      const { buildWorkingNamespace } = await import('@/lib/catalog');
      const working: Record<string, string> = {};
      for (const slice of WORKING_SLICES) {
        const [lng, ns] = slice.split('/');
        working[slice] = JSON.stringify(await buildWorkingNamespace('p1', ns, lng));
      }
      await writeFile(GOLDEN_PATH, JSON.stringify({ published, working }, null, 2) + '\n');
      return;
    }
    const expected = { ...(golden.published as Record<string, string>) };
    expect(langBody).toBe(expected[langFile]);
    delete expected[langFile];
    expect(files).toEqual(Object.keys(expected).sort());
    for (const f of files) {
      const actual = await readFile(path.join(dataDir, f));
      expect(actual.equals(Buffer.from(expected[f], 'utf8')), f).toBe(true);
    }
  });

  it('cdn golden: working-copy CDN body (buildWorkingNamespace) matches byte for byte', async () => {
    const { buildWorkingNamespace } = await import('@/lib/catalog');
    const expected = golden.working as Record<string, string>;
    expect(Object.keys(expected).sort()).toEqual([...WORKING_SLICES].sort());
    for (const [slice, body] of Object.entries(expected)) {
      const [lng, ns] = slice.split('/');
      const data = await buildWorkingNamespace('p1', ns, lng);
      expect(
        Buffer.from(JSON.stringify(data), 'utf8').equals(Buffer.from(body, 'utf8')),
        slice,
      ).toBe(true);
    }
  });
});

describe('ED-P1: drafts are not published', () => {
  const setStatus = (keyId: string, lang: string, contentStatus: string) => {
    for (const ns of NAMESPACES) {
      for (const k of ns.keys) {
        for (const t of k.translations) {
          if (t.keyId === keyId && t.languageCode === lang) t.contentStatus = contentStatus;
        }
      }
    }
  };
  const without = (body: string, ...drop: string[]) => {
    const obj = JSON.parse(body) as Record<string, string>;
    for (const k of drop) delete obj[k];
    return JSON.stringify(obj);
  };

  it('omits draft values from published slices and the working-copy CDN body', async () => {
    setStatus('k3', 'nl', 'draft');
    setStatus('k1', 'de', 'draft');
    try {
      const { publishWithManifest } = await import('@/lib/publish-manifest');
      const res = await publishWithManifest('p1', 'staging', { userEmail: 'golden@test' });
      expect(res.status).toBe('published');
      const pub = golden.published as Record<string, string>;
      const read = (f: string) => readFile(path.join(dataDir, f), 'utf8');

      // Draft keys are left out (i18next falls back); everything else is unchanged.
      expect(await read('cdn/p1/staging/nl/common.json')).toBe(
        without(pub['cdn/p1/production/nl/common.json'], 'cart.items_other'),
      );
      expect(await read('cdn/p1/staging/de/common.json')).toBe(
        without(pub['cdn/p1/production/de/common.json'], 'welcome.title'),
      );
      expect(await read('cdn/p1/staging/en/common.json')).toBe(
        pub['cdn/p1/production/en/common.json'],
      );
      expect(await read('cdn/p1/staging/nl/errors.json')).toBe(
        pub['cdn/p1/production/nl/errors.json'],
      );

      const { buildWorkingNamespace } = await import('@/lib/catalog');
      const working = golden.working as Record<string, string>;
      expect(JSON.stringify(await buildWorkingNamespace('p1', 'common', 'nl'))).toBe(
        without(working['nl/common'], 'cart.items_other'),
      );
      expect(JSON.stringify(await buildWorkingNamespace('p1', 'common', 'de'))).toBe(
        without(working['de/common'], 'welcome.title'),
      );
    } finally {
      setStatus('k3', 'nl', 'active');
      setStatus('k1', 'de', 'active');
    }
  });

  it('legacy publishProjectVersion (MCP publish) skips drafts too', async () => {
    setStatus('k3', 'nl', 'draft');
    try {
      const { publishProjectVersion } = await import('@/lib/catalog');
      state.published = [];
      await publishProjectVersion('p1', 'legacy', ['nl']);
      const nl = state.published.find(
        (p) => p.languageCode === 'nl' && p.namespace === 'common',
      ) as { data?: Record<string, string> } | undefined;
      expect(nl).toBeTruthy();
      expect(Object.keys(nl!.data ?? {})).not.toContain('cart.items_other');
      expect(Object.keys(nl!.data ?? {})).toContain('cart.items_one');
    } finally {
      setStatus('k3', 'nl', 'active');
    }
  });
});
