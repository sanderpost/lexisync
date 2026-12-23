/**
 * SR-02: Source Releases — service layer (API, CLI and later dashboard/MCP share this).
 *
 * A source release is a named source version / CDN version tag with its own key manifest
 * (SourceReleaseKey). Freezing pins the values (SourceReleasePin) so later edits to the
 * working copy no longer change that release.
 */
import prisma from '@/lib/prisma';
import { isSafeCdnSegment } from '@/lib/cdn-paths';
import { isPublishable } from '@/lib/editor-v2/publish';

/** Names that are CDN path segments with a special meaning and can never be a release. */
export const RESERVED_RELEASE_NAMES = [
  'latest',
  'current',
  'immutable',
  'variants',
  'preview',
] as const;

export type ReleaseCreatedBy = 'dashboard' | 'api' | 'cli' | 'mcp';
export type KeyRef = { namespace: string; identifier: string };
export type KeySelector = string | KeyRef;

/** Typed error so routes map failures to HTTP status codes. */
export class SourceReleaseError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'SourceReleaseError';
  }
}

/** Same rules as CDN version tags: non-empty, URL-safe segment, no reserved names. */
export function validateReleaseName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new SourceReleaseError('validation_error', 'Release name is required', 400);
  }
  const name = raw.trim();
  if (!name) {
    throw new SourceReleaseError('validation_error', 'Release name is required', 400);
  }
  if (!isSafeCdnSegment(name) || /\s/.test(name)) {
    throw new SourceReleaseError(
      'validation_error',
      'Release name must be a URL-safe path segment (no spaces, "/", "\\", "?", "#", "%")',
      400,
    );
  }
  if ((RESERVED_RELEASE_NAMES as readonly string[]).includes(name.toLowerCase())) {
    throw new SourceReleaseError(
      'validation_error',
      `Release name "${name}" is reserved (${RESERVED_RELEASE_NAMES.join(', ')})`,
      400,
    );
  }
  return name;
}

type Db = typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const notFound = (name: string) =>
  new SourceReleaseError('not_found', `Release "${name}" not found`, 404);

const refKey = (r: KeyRef) => `${r.namespace}\u0000${r.identifier}`;

/**
 * Resolve selectors (key ids and/or { namespace, identifier }) to project key ids.
 * Unknown selectors are returned in `missing`.
 */
async function resolveKeys(
  db: Db,
  projectId: string,
  selectors: KeySelector[],
): Promise<{ ids: string[]; missing: KeySelector[] }> {
  const ids = new Set<string>();
  const missing: KeySelector[] = [];
  const wantIds = selectors.filter((s): s is string => typeof s === 'string');
  const wantRefs = selectors.filter((s): s is KeyRef => typeof s !== 'string');

  if (wantIds.length) {
    const rows = await db.key.findMany({
      where: { id: { in: [...new Set(wantIds)] }, namespace: { projectId } },
      select: { id: true },
    });
    const found = new Set(rows.map((r) => r.id));
    for (const id of wantIds) found.has(id) ? ids.add(id) : missing.push(id);
  }

  if (wantRefs.length) {
    const rows = await db.key.findMany({
      where: {
        namespace: { projectId },
        OR: wantRefs.map((r) => ({
          identifier: r.identifier,
          namespace: { name: r.namespace },
        })),
      },
      select: { id: true, identifier: true, namespace: { select: { name: true } } },
    });
    const byRef = new Map(
      rows.map((r) => [refKey({ namespace: r.namespace.name, identifier: r.identifier }), r.id]),
    );
    for (const r of wantRefs) {
      const id = byRef.get(refKey(r));
      if (id) ids.add(id);
      else missing.push(r);
    }
  }
  return { ids: [...ids], missing };
}

/** Idempotently add key ids to a release manifest. Returns how many were new. */
async function addKeyIds(db: Db, releaseId: string, ids: string[]) {
  const existing = await db.sourceReleaseKey.findMany({
    where: { releaseId, keyId: { in: ids } },
    select: { keyId: true },
  });
  const present = new Set(existing.map((e) => e.keyId));
  const fresh = ids.filter((id) => !present.has(id));
  if (fresh.length) {
    await db.sourceReleaseKey.createMany({
      data: fresh.map((keyId) => ({ releaseId, keyId })),
      skipDuplicates: true,
    });
  }
  return { added: fresh.length, alreadyPresent: ids.length - fresh.length };
}

type PinRow = {
  keyId: string;
  languageCode: string;
  value: string;
  translationRevisionId: string | null;
};

/**
 * Pin values for a release being frozen: from its latest published manifest, else from the
 * current publishable (non-draft) working copy. Only keys in the release manifest are pinned.
 */
async function pinSourceFor(
  db: Db,
  projectId: string,
  release: { id: string; name: string },
): Promise<{ source: 'manifest' | 'working_copy'; pins: PinRow[] }> {
  const manifestKeys = await db.sourceReleaseKey.findMany({
    where: { releaseId: release.id },
    select: { keyId: true },
  });
  const keyIds = manifestKeys.map((k) => k.keyId);
  const manifest = await db.publicationManifest.findFirst({
    where: {
      projectId,
      status: 'published',
      OR: [{ releaseId: release.id }, { version: release.name }],
    },
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    select: { id: true },
  });
  if (!keyIds.length) return { source: manifest ? 'manifest' : 'working_copy', pins: [] };

  if (manifest) {
    const entries = await db.publicationManifestEntry.findMany({
      where: { manifestId: manifest.id, keyId: { in: keyIds } },
      select: { keyId: true, languageCode: true, value: true, translationRevisionId: true },
    });
    return { source: 'manifest', pins: entries };
  }

  const translations = await db.translation.findMany({
    where: { keyId: { in: keyIds } },
    select: {
      keyId: true,
      languageCode: true,
      value: true,
      contentStatus: true,
      currentRevisionId: true,
    },
  });
  return {
    source: 'working_copy',
    pins: translations
      .filter((t) => isPublishable(t))
      .map((t) => ({
        keyId: t.keyId,
        languageCode: t.languageCode,
        value: t.value,
        translationRevisionId: t.currentRevisionId,
      })),
  };
}

/** Freeze an open release inside `db` (transaction): status, frozenAt, pins. */
async function freezeInTx(db: Db, projectId: string, release: { id: string; name: string }) {
  const { source, pins } = await pinSourceFor(db, projectId, release);
  if (pins.length) {
    await db.sourceReleasePin.createMany({
      data: pins.map((p) => ({ releaseId: release.id, ...p })),
      skipDuplicates: true,
    });
  }
  const frozenAt = new Date();
  await db.sourceRelease.update({
    where: { id: release.id },
    data: { status: 'frozen', frozenAt },
  });
  return { name: release.name, frozenAt, pinSource: source, pinCount: pins.length };
}

export type CreateReleaseInput = {
  projectId: string;
  name: string;
  basedOn?: string | null;
  keys?: KeySelector[] | null;
  freezePrevious?: boolean;
  createdBy?: ReleaseCreatedBy | null;
};

export async function createOrEnsureRelease(input: CreateReleaseInput) {
  const name = validateReleaseName(input.name);
  const basedOn =
    input.basedOn == null || input.basedOn === '' ? null : validateReleaseName(input.basedOn);
  const freezePrevious = input.freezePrevious !== false;
  const { projectId } = input;

  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.sourceRelease.findUnique({
        where: { projectId_name: { projectId, name } },
      });

      if (existing) {
        let keys: { added: number; alreadyPresent: number; missing: KeySelector[] } | undefined;
        if (input.keys && input.keys.length) {
          const resolved = await resolveKeys(tx, projectId, input.keys);
          if (existing.status !== 'open') {
            const present = await tx.sourceReleaseKey.findMany({
              where: { releaseId: existing.id, keyId: { in: resolved.ids } },
              select: { keyId: true },
            });
            if (present.length !== resolved.ids.length) {
              throw new SourceReleaseError(
                'release_not_open',
                `Release "${name}" is ${existing.status}; keys can only be added to an open release`,
                409,
              );
            }
            keys = { added: 0, alreadyPresent: resolved.ids.length, missing: resolved.missing };
          } else {
            keys = {
              ...(await addKeyIds(tx, existing.id, resolved.ids)),
              missing: resolved.missing,
            };
          }
        }
        return {
          created: false as const,
          release: await summarize(tx, existing.id),
          keys,
          frozenPrevious: null,
        };
      }

      let basedOnId: string | null = null;
      let seedIds: string[];
      let missing: KeySelector[] = [];
      if (input.keys) {
        const resolved = await resolveKeys(tx, projectId, input.keys);
        seedIds = resolved.ids;
        missing = resolved.missing;
        if (basedOn) {
          const base = await tx.sourceRelease.findUnique({
            where: { projectId_name: { projectId, name: basedOn } },
            select: { id: true },
          });
          if (!base)
            throw new SourceReleaseError('not_found', `Base release "${basedOn}" not found`, 404);
          basedOnId = base.id;
        }
      } else if (basedOn) {
        const base = await tx.sourceRelease.findUnique({
          where: { projectId_name: { projectId, name: basedOn } },
          select: { id: true },
        });
        if (!base)
          throw new SourceReleaseError('not_found', `Base release "${basedOn}" not found`, 404);
        basedOnId = base.id;
        const rows = await tx.sourceReleaseKey.findMany({
          where: { releaseId: base.id },
          select: { keyId: true },
        });
        seedIds = rows.map((r) => r.keyId);
      } else {
        const rows = await tx.key.findMany({
          where: { namespace: { projectId } },
          select: { id: true },
        });
        seedIds = rows.map((r) => r.id);
      }

      // Freeze the most recent previous open release before the new one exists.
      let frozenPrevious: Awaited<ReturnType<typeof freezeInTx>> | null = null;
      if (freezePrevious) {
        const prev = await tx.sourceRelease.findFirst({
          where: { projectId, status: 'open' },
          orderBy: { createdAt: 'desc' },
          select: { id: true, name: true },
        });
        if (prev) frozenPrevious = await freezeInTx(tx, projectId, prev);
      }

      const release = await tx.sourceRelease.create({
        data: { projectId, name, basedOnId, createdBy: input.createdBy ?? null },
      });
      if (seedIds.length) {
        await tx.sourceReleaseKey.createMany({
          data: seedIds.map((keyId) => ({ releaseId: release.id, keyId })),
          skipDuplicates: true,
        });
      }
      return {
        created: true as const,
        release: await summarize(tx, release.id),
        keys: { added: seedIds.length, alreadyPresent: 0, missing },
        frozenPrevious,
      };
    },
    { isolationLevel: 'Serializable' },
  );
}

export async function freezeRelease(projectId: string, rawName: string) {
  const name = validateReleaseName(rawName);
  return prisma.$transaction(
    async (tx) => {
      const release = await tx.sourceRelease.findUnique({
        where: { projectId_name: { projectId, name } },
      });
      if (!release) throw notFound(name);
      if (release.status === 'archived') {
        throw new SourceReleaseError('release_archived', `Release "${name}" is archived`, 409);
      }
      if (release.status === 'frozen') {
        return { changed: false, release: await summarize(tx, release.id), pinSource: null };
      }
      const res = await freezeInTx(tx, projectId, release);
      return { changed: true, release: await summarize(tx, release.id), pinSource: res.pinSource };
    },
    { isolationLevel: 'Serializable' },
  );
}

export async function addKeysToRelease(
  projectId: string,
  rawName: string,
  selectors: KeySelector[],
) {
  const name = validateReleaseName(rawName);
  return prisma.$transaction(async (tx) => {
    const release = await tx.sourceRelease.findUnique({
      where: { projectId_name: { projectId, name } },
    });
    if (!release) throw notFound(name);
    const resolved = await resolveKeys(tx, projectId, selectors);
    if (release.status !== 'open') {
      const present = await tx.sourceReleaseKey.findMany({
        where: { releaseId: release.id, keyId: { in: resolved.ids } },
        select: { keyId: true },
      });
      if (present.length !== resolved.ids.length) {
        throw new SourceReleaseError(
          'release_not_open',
          `Release "${name}" is ${release.status}; keys can only be added to an open release`,
          409,
        );
      }
    }
    const counts =
      release.status === 'open'
        ? await addKeyIds(tx, release.id, resolved.ids)
        : { added: 0, alreadyPresent: resolved.ids.length };
    return {
      release: await summarize(tx, release.id),
      ...counts,
      missing: resolved.missing,
    };
  });
}

async function summarize(db: Db, id: string) {
  const r = await db.sourceRelease.findUniqueOrThrow({
    where: { id },
    include: {
      basedOn: { select: { id: true, name: true } },
      _count: { select: { keys: true, pins: true } },
    },
  });
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    frozenAt: r.frozenAt ? r.frozenAt.toISOString() : null,
    basedOn: r.basedOn ? { id: r.basedOn.id, name: r.basedOn.name } : null,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    keyCount: r._count.keys,
    pinCount: r._count.pins,
  };
}

export async function listReleases(projectId: string) {
  const rows = await prisma.sourceRelease.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const summaries = await Promise.all(rows.map((r) => summarize(prisma, r.id)));
  if (!summaries.length) return [];

  const releaseIds = summaries.map((s) => s.id);
  const releaseNames = summaries.map((s) => s.name);
  const manifests = await prisma.publicationManifest.findMany({
    where: {
      projectId,
      status: 'published',
      OR: [{ releaseId: { in: releaseIds } }, { version: { in: releaseNames } }],
    },
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    select: { releaseId: true, version: true, publishedAt: true, createdAt: true },
  });

  const latestByReleaseId = new Map<string, string>();
  const latestByVersion = new Map<string, string>();
  for (const m of manifests) {
    const ts = (m.publishedAt ?? m.createdAt).toISOString();
    if (m.releaseId && !latestByReleaseId.has(m.releaseId)) {
      latestByReleaseId.set(m.releaseId, ts);
    }
    if (!latestByVersion.has(m.version)) {
      latestByVersion.set(m.version, ts);
    }
  }

  return summaries.map((s) => ({
    ...s,
    latestPublishedAt: latestByReleaseId.get(s.id) ?? latestByVersion.get(s.name) ?? null,
  }));
}

export type ListReleasePinsOptions = {
  search?: string;
  languageCode?: string;
  limit?: number;
  offset?: number;
};

/**
 * SR-07: list pins for a release (primarily frozen releases), filterable by search and language.
 */
export async function listReleasePins(
  projectId: string,
  rawName: string,
  options: ListReleasePinsOptions = {},
) {
  const name = validateReleaseName(rawName);
  const release = await prisma.sourceRelease.findUnique({
    where: { projectId_name: { projectId, name } },
    select: { id: true, name: true, status: true },
  });
  if (!release) throw notFound(name);

  const search = typeof options.search === 'string' ? options.search.trim() : '';
  const languageCode = typeof options.languageCode === 'string' ? options.languageCode.trim() : '';
  const rawLimit =
    typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.floor(options.limit)
      : 100;
  const rawOffset =
    typeof options.offset === 'number' && Number.isFinite(options.offset)
      ? Math.floor(options.offset)
      : 0;
  const limit = Math.min(200, Math.max(1, rawLimit));
  const offset = Math.max(0, rawOffset);

  const where: NonNullable<Parameters<typeof prisma.sourceReleasePin.findMany>[0]>['where'] = {
    releaseId: release.id,
    ...(languageCode ? { languageCode } : {}),
    ...(search
      ? {
          OR: [
            { value: { contains: search, mode: 'insensitive' } },
            { key: { identifier: { contains: search, mode: 'insensitive' } } },
            { key: { namespace: { name: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.sourceReleasePin.count({ where }),
    prisma.sourceReleasePin.findMany({
      where,
      orderBy: [
        { key: { namespace: { name: 'asc' } } },
        { key: { identifier: 'asc' } },
        { languageCode: 'asc' },
      ],
      take: limit,
      skip: offset,
      select: {
        keyId: true,
        languageCode: true,
        value: true,
        translationRevisionId: true,
        updatedAt: true,
        key: {
          select: {
            identifier: true,
            namespace: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  return {
    release: release.name,
    status: release.status,
    total,
    limit,
    offset,
    pins: rows.map((p) => ({
      keyId: p.keyId,
      namespace: p.key.namespace.name,
      identifier: p.key.identifier,
      languageCode: p.languageCode,
      value: p.value,
      translationRevisionId: p.translationRevisionId,
      updatedAt: p.updatedAt.toISOString(),
    })),
  };
}

export async function getReleaseDetail(projectId: string, rawName: string) {
  const name = validateReleaseName(rawName);
  const release = await prisma.sourceRelease.findUnique({
    where: { projectId_name: { projectId, name } },
    select: { id: true },
  });
  if (!release) throw notFound(name);
  const summary = await summarize(prisma, release.id);
  const manifests = await prisma.publicationManifest.findMany({
    where: { projectId, OR: [{ releaseId: release.id }, { version: name }] },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: {
      id: true,
      version: true,
      status: true,
      source: true,
      entryCount: true,
      languages: true,
      publishedAt: true,
      createdAt: true,
      releaseId: true,
    },
  });
  return {
    ...summary,
    manifests: manifests.map((m) => ({
      ...m,
      publishedAt: m.publishedAt ? m.publishedAt.toISOString() : null,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function upsertReleasePin(
  projectId: string,
  rawName: string,
  pin: {
    keyId?: unknown;
    key?: KeyRef;
    languageCode?: unknown;
    value?: unknown;
    translationRevisionId?: unknown;
  },
) {
  const name = validateReleaseName(rawName);
  const languageCode = typeof pin.languageCode === 'string' ? pin.languageCode.trim() : '';
  if (!languageCode) {
    throw new SourceReleaseError('validation_error', 'languageCode is required', 400);
  }
  if (typeof pin.value !== 'string') {
    throw new SourceReleaseError('validation_error', 'value must be a string', 400);
  }
  const value = pin.value;
  const translationRevisionId =
    typeof pin.translationRevisionId === 'string' && pin.translationRevisionId
      ? pin.translationRevisionId
      : null;

  const release = await prisma.sourceRelease.findUnique({
    where: { projectId_name: { projectId, name } },
  });
  if (!release) throw notFound(name);
  if (release.status !== 'frozen') {
    throw new SourceReleaseError(
      'release_not_frozen',
      `Release "${name}" is ${release.status}; pins can only be edited on a frozen release`,
      409,
    );
  }

  let keyId: string | undefined;
  if (typeof pin.keyId === 'string' && pin.keyId) {
    keyId = pin.keyId;
  } else if (
    pin.key &&
    typeof pin.key.namespace === 'string' &&
    typeof pin.key.identifier === 'string'
  ) {
    const resolved = await resolveKeys(prisma, projectId, [pin.key]);
    keyId = resolved.ids[0];
  }
  if (!keyId) {
    throw new SourceReleaseError(
      'validation_error',
      'keyId (or key { namespace, identifier }) is required',
      400,
    );
  }
  const inRelease = await prisma.sourceReleaseKey.findUnique({
    where: { releaseId_keyId: { releaseId: release.id, keyId } },
  });
  if (!inRelease) {
    throw new SourceReleaseError('key_not_in_release', `Key is not part of release "${name}"`, 404);
  }
  if (translationRevisionId) {
    const rev = await prisma.translationRevision.findFirst({
      where: { id: translationRevisionId, keyId, languageCode },
      select: { id: true },
    });
    if (!rev) {
      throw new SourceReleaseError(
        'validation_error',
        'translationRevisionId does not belong to this key and language',
        400,
      );
    }
  }

  const row = await prisma.sourceReleasePin.upsert({
    where: { releaseId_keyId_languageCode: { releaseId: release.id, keyId, languageCode } },
    create: { releaseId: release.id, keyId, languageCode, value, translationRevisionId },
    update: { value, translationRevisionId },
  });
  return {
    releaseId: release.id,
    release: name,
    keyId: row.keyId,
    languageCode: row.languageCode,
    value: row.value,
    translationRevisionId: row.translationRevisionId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * SR-03: optional `release` target on key-push endpoints. Returns the validated name, or
 * undefined when no release was requested (omitted, null or blank) — callers then keep the
 * pre-SR-03 behavior.
 */
export function optionalReleaseName(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'string' && !raw.trim()) return undefined;
  return validateReleaseName(raw);
}

/**
 * SR-03: fail-fast check that a release exists and is open, so push endpoints can reject
 * before mutating any keys. 400 invalid name, 404 unknown release, 409 frozen/archived.
 */
export async function assertOpenRelease(projectId: string, rawName: string) {
  const name = validateReleaseName(rawName);
  const release = await prisma.sourceRelease.findUnique({
    where: { projectId_name: { projectId, name } },
  });
  if (!release) throw notFound(name);
  if (release.status !== 'open') {
    throw new SourceReleaseError(
      'release_not_open',
      `Release "${name}" is ${release.status}; keys can only be pushed to an open release`,
      409,
    );
  }
  return release;
}

/**
 * SR-03: attach pushed keys to `releaseName` and to every newer (createdAt >= target) open
 * release of the project. Frozen and archived releases are never touched. Idempotent.
 */
export async function attachKeysToReleaseAndNewerOpen(
  projectId: string,
  releaseName: string,
  keyIds: string[],
) {
  const name = validateReleaseName(releaseName);
  const ids = [...new Set(keyIds.filter((id) => typeof id === 'string' && id))];
  return prisma.$transaction(async (tx) => {
    const target = await tx.sourceRelease.findUnique({
      where: { projectId_name: { projectId, name } },
    });
    if (!target) throw notFound(name);
    if (target.status !== 'open') {
      throw new SourceReleaseError(
        'release_not_open',
        `Release "${name}" is ${target.status}; keys can only be pushed to an open release`,
        409,
      );
    }
    const targets = await tx.sourceRelease.findMany({
      where: { projectId, status: 'open', createdAt: { gte: target.createdAt } },
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' },
    });
    let added = 0;
    if (ids.length) {
      for (const r of targets) {
        const res = await tx.sourceReleaseKey.createMany({
          data: ids.map((keyId) => ({ releaseId: r.id, keyId })),
          skipDuplicates: true,
        });
        added += res.count;
      }
    }
    return { release: name, releases: targets.map((r) => r.name), keyCount: ids.length, added };
  });
}
