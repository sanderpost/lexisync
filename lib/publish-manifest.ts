import { createHash } from 'crypto';
import prisma from '@/lib/prisma';
import { hashJson, putCdnLanguages, putCdnSlice } from '@/lib/cdn-storage';
import { appCdnSliceUrl } from '@/lib/cdn-paths';
import { enqueueOutbox, processOutboxEvent } from '@/lib/outbox';
import { approvedPublishValue, isPublishable } from '@/lib/editor-v2/publish';
import { valueHash } from '@/lib/revisions';
import type { PublishActor } from '@/lib/publish-audit';
import { validateProject } from '@/lib/quality';
import { dispatchWebhooks } from '@/lib/webhooks';
import { notifyPublishFailed } from '@/lib/notification-events';
import { SourceReleaseError } from '@/lib/source-releases';
import { VariantError } from '@/lib/variants';

function hashKey(parts: string[]): string {
  return createHash('sha256').update(parts.join('|'), 'utf8').digest('hex').slice(0, 40);
}

export type ManifestPublishResult = {
  manifestId: string;
  version: string;
  status: string;
  languages: string[];
  namespaces: string[];
  slices: number;
  entryCount: number;
  blobOk: boolean;
  sampleUrls: { tag: string; hash: string; language: string; namespace: string }[];
  languagesUrl?: string;
  error?: string;
  idempotencyKey: string;
  eventId?: string;
  publishedAt?: string;
  /** SR-04: source release this manifest belongs to (null for unregistered version tags). */
  releaseId?: string | null;
  /** VAR-03: variant slug when this result represents a single variant (e.g. rollback). */
  variantSlug?: string;
  /** VAR-03: per-variant publish summaries when variants were published alongside Base. */
  variants?: VariantPublishSummary[];
  /** BUG-06: true when the candidate content equals the live publication (no new manifest). */
  unchanged?: boolean;
};

export type VariantPublishSummary = {
  slug: string;
  manifestId: string;
  status: string;
  entryCount: number;
  overrideCount: number;
  blobOk: boolean;
  error?: string;
  publishedAt?: string;
};

type PublishVariantTarget = {
  id: string;
  slug: string;
  parentId: string | null;
  archivedAt: Date | null;
  parent: { id: string; slug: string; archivedAt: Date | null } | null;
};

/**
 * VAR-03: resolve the non-archived variants to publish alongside Base.
 * - When `requested` is omitted: all non-archived variants of the project (empty = zero extra work).
 * - When `requested` is provided: validate every slug exists and is not archived (404 / 400).
 */
async function resolvePublishVariants(
  projectId: string,
  requested?: string[],
): Promise<PublishVariantTarget[]> {
  if (requested === undefined) {
    if (!prisma.variant?.findMany) return [];
    return prisma.variant.findMany({
      where: { projectId, archivedAt: null },
      select: {
        id: true,
        slug: true,
        parentId: true,
        archivedAt: true,
        parent: { select: { id: true, slug: true, archivedAt: true } },
      },
      orderBy: [{ parentId: 'asc' }, { slug: 'asc' }],
    });
  }

  const seen = new Set<string>();
  const slugs: string[] = [];
  for (const raw of requested) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new VariantError('invalid_slug', 'Variant slugs must be non-empty strings', 400);
    }
    const s = raw.trim();
    if (!seen.has(s)) {
      seen.add(s);
      slugs.push(s);
    }
  }
  if (slugs.length === 0) return [];

  const rows = await prisma.variant.findMany({
    where: { projectId, slug: { in: slugs } },
    select: {
      id: true,
      slug: true,
      parentId: true,
      archivedAt: true,
      parent: { select: { id: true, slug: true, archivedAt: true } },
    },
  });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));
  const ordered: PublishVariantTarget[] = [];
  for (const slug of slugs) {
    const row = bySlug.get(slug);
    if (!row) {
      throw new VariantError('variant_not_found', `Variant "${slug}" not found`, 404);
    }
    if (row.archivedAt !== null) {
      throw new VariantError(
        'variant_archived',
        `Variant "${slug}" is archived and cannot be published`,
        400,
      );
    }
    ordered.push(row);
  }
  return ordered;
}

type ReleaseScope = { id: string; name: string; status: string; keyIds: Set<string> };

/**
 * SR-04: look up the Source Release a version tag belongs to. Null when the tag is not a
 * registered release (legacy behavior). Archived releases reject publish/rollback with 409.
 */
async function releaseScopeFor(projectId: string, version: string): Promise<ReleaseScope | null> {
  const release = await prisma.sourceRelease.findUnique({
    where: { projectId_name: { projectId, name: version } },
    select: { id: true, name: true, status: true },
  });
  if (!release) return null;
  if (release.status === 'archived') {
    throw new SourceReleaseError(
      'release_archived',
      'Release "' + version + '" is archived; it cannot be published or rolled back',
      409,
    );
  }
  const keys = await prisma.sourceReleaseKey.findMany({
    where: { releaseId: release.id },
    select: { keyId: true },
  });
  return { ...release, keyIds: new Set(keys.map((k) => k.keyId)) };
}

/** SR-04: only namespaces that contain at least one key of the release. */
function releaseNamespaceNames(
  namespaces: { name: string; keys: { id: string }[] }[],
  release: ReleaseScope,
): string[] {
  return namespaces
    .filter((ns) => ns.keys.some((k) => release.keyIds.has(k.id)))
    .map((ns) => ns.name);
}

type FingerprintEntry = {
  keyId: string;
  namespace: string;
  identifier: string;
  languageCode: string;
  valueHash: string;
};

/** BUG-06: order-independent fingerprint of a manifest entry set. */
export function entriesFingerprint(entries: FingerprintEntry[]): string {
  return entries
    .map((e) => [e.namespace, e.identifier, e.languageCode, e.keyId, e.valueHash].join('\u0000'))
    .sort()
    .join('\u0001');
}

type SliceEntry = { namespace: string; identifier: string; languageCode: string; value: string };

export type ManifestCdnUrl = {
  language: string;
  namespace: string;
  variantSlug: string;
  tag: string;
  immutable: string;
  contentHash: string;
};

/**
 * BUG-06: public tag + immutable CDN URLs for every slice of a manifest.
 * Uses the stored content hash of the live catalog row when that row still holds
 * exactly this manifest's slice; otherwise recomputes the hash from the snapshot.
 */
export function manifestCdnUrls(
  manifest: { projectId: string; version: string; variantSlug?: string | null },
  entries: SliceEntry[],
  catalogs: {
    version: string;
    variantSlug: string;
    languageCode: string;
    namespace: string;
    data: unknown;
    contentHash: string | null;
  }[],
): ManifestCdnUrl[] {
  const variantSlug = manifest.variantSlug || '';
  const bySlice = new Map<string, Record<string, string>>();
  for (const e of entries) {
    const k = `${e.languageCode}::${e.namespace}`;
    let map = bySlice.get(k);
    if (!map) {
      map = {};
      bySlice.set(k, map);
    }
    map[e.identifier] = e.value;
  }
  const canonical = (data: unknown) =>
    data && typeof data === 'object'
      ? JSON.stringify(
          Object.entries(data as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : '';
  const out: ManifestCdnUrl[] = [];
  for (const [sliceKey, data] of bySlice) {
    const [language, namespace] = sliceKey.split('::');
    const live = catalogs.find(
      (c) =>
        c.version === manifest.version &&
        (c.variantSlug || '') === variantSlug &&
        c.languageCode === language &&
        c.namespace === namespace,
    );
    const contentHash =
      live?.contentHash && canonical(live.data) === canonical(data)
        ? live.contentHash
        : hashJson(data);
    const variantOpt = variantSlug ? { variantSlug } : {};
    out.push({
      language,
      namespace,
      variantSlug,
      contentHash,
      tag: appCdnSliceUrl(manifest.projectId, manifest.version, language, namespace, variantOpt),
      immutable: appCdnSliceUrl(manifest.projectId, manifest.version, language, namespace, {
        ...variantOpt,
        hash: contentHash,
      }),
    });
  }
  return out.sort(
    (a, b) => a.language.localeCompare(b.language) || a.namespace.localeCompare(b.namespace),
  );
}

async function latestPublishedManifest(projectId: string, version: string, variantSlug: string) {
  const model = prisma.publicationManifest as unknown as {
    findFirst?: (args: unknown) => Promise<{
      id: string;
      version: string;
      languages: string[];
      namespaces: string[];
      entryCount: number;
      publishedAt: Date | null;
      releaseId?: string | null;
      entries: FingerprintEntry[];
    } | null>;
  };
  if (typeof model.findFirst !== 'function') return null;
  return model.findFirst({
    where: { projectId, version, variantSlug, status: 'published' },
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    include: { entries: true },
  });
}

async function variantOverrideMap(
  targetVariants: PublishVariantTarget[],
  entries: { keyId: string }[],
  onlyApproved: boolean,
): Promise<Map<string, string>> {
  const baseKeyIds = [...new Set(entries.map((e) => e.keyId))];
  const allVariantIds = new Set<string>();
  for (const v of targetVariants) {
    allVariantIds.add(v.id);
    if (v.parent && v.parent.archivedAt === null) allVariantIds.add(v.parent.id);
  }
  const overrideRows =
    baseKeyIds.length && allVariantIds.size
      ? await prisma.variantOverride.findMany({
          where: {
            variantId: { in: [...allVariantIds] },
            keyId: { in: baseKeyIds },
            contentStatus: 'active',
            ...(onlyApproved ? { reviewStatus: 'approved' } : {}),
          },
          select: { variantId: true, keyId: true, languageCode: true, value: true },
        })
      : [];
  const map = new Map<string, string>();
  for (const ov of overrideRows) {
    map.set(`${ov.variantId}::${ov.keyId}::${ov.languageCode}`, ov.value);
  }
  return map;
}

/** Effective entries of one variant: child override → active parent override → Base. */
function variantEntriesFor<
  T extends { keyId: string; languageCode: string; value: string; valueHash: string },
>(
  v: PublishVariantTarget,
  entries: T[],
  overrideMap: Map<string, string>,
): { entries: T[]; overrideCount: number } {
  const activeParentId = v.parent && v.parent.archivedAt === null ? v.parent.id : null;
  let overrideCount = 0;
  const out = entries.map((e) => {
    const childVal = overrideMap.get(`${v.id}::${e.keyId}::${e.languageCode}`);
    if (childVal !== undefined) {
      overrideCount += 1;
      return { ...e, value: childVal, valueHash: valueHash(childVal) };
    }
    if (activeParentId) {
      const parentVal = overrideMap.get(`${activeParentId}::${e.keyId}::${e.languageCode}`);
      if (parentVal !== undefined) {
        overrideCount += 1;
        return { ...e, value: parentVal, valueHash: valueHash(parentVal) };
      }
    }
    return e;
  });
  return { entries: out, overrideCount };
}

/**
 * TX: build PublicationManifest + entries from working copy heads + outbox event.
 * Then process outbox (blob + PublishedCatalog) idempotently.
 */
export async function publishWithManifest(
  projectId: string,
  version: string,
  actor: PublishActor = {},
  languages?: string[],
  opts?: {
    idempotencyKey?: string;
    restoredFromId?: string;
    source?: string;
    /** P2-05: publish approvedRevisionId for target languages. Default publishes the current value. */
    onlyApproved?: boolean;
    /** VAR-03: explicit variant slugs to publish alongside Base (omitted = all active variants). */
    variants?: string[];
    /** BUG-06: re-publish even when nothing changed since the last publication. */
    force?: boolean;
  },
): Promise<ManifestPublishResult> {
  const onlyApproved = opts?.onlyApproved === true;
  const force = opts?.force === true;
  const idempotencyKey = onlyApproved
    ? hashKey([
        'publish-approved',
        opts?.idempotencyKey || '',
        projectId,
        version,
        (languages || []).slice().sort().join(','),
        opts?.restoredFromId || 'head',
        opts?.idempotencyKey ? '' : String(Date.now()),
      ])
    : opts?.idempotencyKey ||
      hashKey([
        'publish',
        projectId,
        version,
        (languages || []).slice().sort().join(','),
        opts?.restoredFromId || 'head',
        // bucket by minute so explicit client keys can still dedupe; without client key allow new publish
        opts?.idempotencyKey ? '' : String(Date.now()),
        // BUG-06: an explicit forced re-publish is never folded into an earlier manifest
        force && !opts?.idempotencyKey ? crypto.randomUUID() : '',
      ]);

  // Idempotent return if this key already fully published
  const existing = await prisma.publicationManifest.findUnique({
    where: { idempotencyKey },
    include: { entries: { take: 1 } },
  });
  if (existing?.status === 'published') {
    return {
      manifestId: existing.id,
      version: existing.version,
      status: existing.status,
      languages: existing.languages,
      namespaces: existing.namespaces,
      slices: existing.entryCount, // approx
      entryCount: existing.entryCount,
      blobOk: true,
      sampleUrls: [],
      idempotencyKey,
      publishedAt: existing.publishedAt?.toISOString(),
      releaseId: existing.releaseId ?? null,
    };
  }

  // ── SR-04: Source Release scope (null = unregistered tag, unchanged behavior)
  const release = await releaseScopeFor(projectId, version);
  const releaseId = release?.id ?? null;

  // ── VAR-03: validate/resolve target variants before mutating anything
  const targetVariants = await resolvePublishVariants(projectId, opts?.variants);

  // ── Phase 2 publication gate
  const gate = await validateProject(projectId, {
    languages,
    version,
    persist: true,
    onlyApproved,
  });
  // SR-04: a release only publishes its own keys, so only those keys can block it.
  // Frozen releases publish pinned values, never the working copy, so working-copy gates
  // (including later edits made for newer releases) do not apply to them.
  const blocking =
    release && release.status !== 'frozen'
      ? gate.blocking.filter((b) => release.keyIds.has(b.keyId))
      : gate.blocking;
  const gateReady = release?.status === 'frozen' ? true : blocking.length === 0;
  if (!gateReady) {
    void dispatchWebhooks(projectId, 'issue', {
      action: 'publish_blocked',
      version,
      blocking: gate.blocking.slice(0, 50),
      byCode: gate.byCode,
    });
    return {
      manifestId: '',
      version,
      status: 'blocked',
      languages: languages || [],
      namespaces: [],
      slices: 0,
      entryCount: 0,
      blobOk: false,
      sampleUrls: [],
      idempotencyKey,
      releaseId,
      error:
        `Publication blocked by quality/review gates (${blocking.length} error(s)). ` +
        `Top: ${blocking
          .slice(0, 5)
          .map((b) => `${b.code}@${b.languageCode}:${b.identifier}`)
          .join('; ')}`,
    };
  }

  // ── Build manifest from working copy (or restore path uses separate function)
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { referenceLng: true },
  });
  const referenceLng = project?.referenceLng || 'en';

  const [namespaces, projectLangs] = await Promise.all([
    prisma.namespace.findMany({
      where: { projectId },
      include: {
        keys: {
          include: {
            translations: true,
          },
        },
      },
    }),
    prisma.projectLanguage.findMany({ where: { projectId } }),
  ]);

  const langSet = new Set<string>();
  for (const pl of projectLangs) langSet.add(pl.code);
  for (const ns of namespaces) {
    for (const key of ns.keys) {
      for (const t of key.translations) langSet.add(t.languageCode);
    }
  }
  const langs = languages?.length ? languages : [...langSet];
  if (!langs.length) langs.push(referenceLng);
  const nsNames = release
    ? releaseNamespaceNames(namespaces, release)
    : namespaces.map((n) => n.name);

  type EntryRow = {
    keyId: string;
    namespace: string;
    identifier: string;
    languageCode: string;
    translationRevisionId: string | null;
    sourceRevisionId: string | null;
    value: string;
    valueHash: string;
  };
  const entries: EntryRow[] = [];

  const approvedValues = new Map<string, string>();
  if (onlyApproved) {
    const ids = [
      ...new Set(
        namespaces.flatMap((ns) =>
          ns.keys.flatMap((key) =>
            key.translations.map((t) => t.approvedRevisionId).filter((id): id is string => !!id),
          ),
        ),
      ),
    ];
    if (ids.length) {
      const revs = await prisma.translationRevision.findMany({
        where: { id: { in: ids } },
        select: { id: true, value: true },
      });
      for (const rev of revs) approvedValues.set(rev.id, rev.value);
    }
  }

  if (release?.status === 'frozen') {
    // SR-04: frozen releases publish their SourceReleasePin snapshot only.
    const pins = await prisma.sourceReleasePin.findMany({
      where: {
        releaseId: release.id,
        ...(languages?.length ? { languageCode: { in: languages } } : {}),
      },
    });
    const keyInfo = new Map<string, { namespace: string; identifier: string }>();
    for (const ns of namespaces) {
      for (const key of ns.keys) {
        if (release.keyIds.has(key.id)) {
          keyInfo.set(key.id, { namespace: ns.name, identifier: key.identifier });
        }
      }
    }
    for (const pin of pins) {
      const info = keyInfo.get(pin.keyId);
      if (!info) continue; // pin for a key outside the release manifest: never published
      entries.push({
        keyId: pin.keyId,
        namespace: info.namespace,
        identifier: info.identifier,
        languageCode: pin.languageCode,
        translationRevisionId: pin.translationRevisionId,
        sourceRevisionId: null,
        value: pin.value,
        valueHash: valueHash(pin.value),
      });
    }
  }

  for (const ns of release?.status === 'frozen' ? [] : namespaces) {
    for (const key of ns.keys) {
      if (release && !release.keyIds.has(key.id)) continue;
      for (const lang of langs) {
        const hit = key.translations.find((t) => t.languageCode === lang);
        // ED-P1: drafts are not published; the key is omitted (i18next fallback).
        if (!hit || !isPublishable(hit)) continue;
        let value = hit.value;
        let revId = hit.currentRevisionId;
        // P2-05: target languages publish the approved revision, not a newer unapproved edit.
        if (onlyApproved && lang !== referenceLng) {
          const chosen = approvedPublishValue(hit.approvedRevisionId, approvedValues);
          if (!chosen) continue;
          value = chosen.value;
          revId = chosen.revisionId;
        }
        // Backfill head revision if legacy row has no revision yet
        if (!revId) {
          const { writeTranslationValue } = await import('@/lib/revisions');
          const r = await writeTranslationValue({
            projectId,
            keyId: key.id,
            languageCode: lang,
            value,
            origin: (hit.origin as 'human') || 'system',
            referenceLng,
            skipIfUnchanged: false,
            actor: { userId: actor.userId, email: actor.userEmail },
          });
          revId = r.revisionId;
        }
        entries.push({
          keyId: key.id,
          namespace: ns.name,
          identifier: key.identifier,
          languageCode: lang,
          translationRevisionId: revId,
          sourceRevisionId: hit.basedOnSourceRevisionId,
          value,
          valueHash: valueHash(value),
        });
      }
    }
  }

  // ── BUG-06: skip a publish whose content is identical to the live publication
  if (
    !force &&
    !opts?.restoredFromId &&
    typeof prisma.publicationManifest.findFirst === 'function'
  ) {
    const liveBase = await latestPublishedManifest(projectId, version, '');
    if (liveBase && entriesFingerprint(liveBase.entries) === entriesFingerprint(entries)) {
      let variantsUnchanged = true;
      const unchangedVariants: VariantPublishSummary[] = [];
      for (const v of targetVariants) {
        const liveVariant = await latestPublishedManifest(projectId, version, v.slug);
        const overrides = await variantOverrideMap(targetVariants, entries, onlyApproved);
        const candidate = variantEntriesFor(v, entries, overrides);
        if (
          !liveVariant ||
          entriesFingerprint(liveVariant.entries) !== entriesFingerprint(candidate.entries)
        ) {
          variantsUnchanged = false;
          break;
        }
        unchangedVariants.push({
          slug: v.slug,
          manifestId: liveVariant.id,
          status: 'published',
          entryCount: liveVariant.entryCount,
          overrideCount: candidate.overrideCount,
          blobOk: true,
          publishedAt: liveVariant.publishedAt?.toISOString(),
        });
      }
      if (variantsUnchanged) {
        const liveSamples = await prisma.publishedCatalog.findMany({
          where: { projectId, version, variantSlug: '' },
          take: 6,
          orderBy: { publishedAt: 'desc' },
        });
        return {
          manifestId: liveBase.id,
          version: liveBase.version,
          status: 'published',
          languages: liveBase.languages,
          namespaces: liveBase.namespaces,
          slices: liveSamples.length || liveBase.entryCount,
          entryCount: liveBase.entryCount,
          blobOk: true,
          unchanged: true,
          sampleUrls: liveSamples
            .filter((s) => s.contentHash)
            .map((s) => ({
              tag: appCdnSliceUrl(projectId, version, s.languageCode, s.namespace),
              hash: appCdnSliceUrl(projectId, version, s.languageCode, s.namespace, {
                hash: s.contentHash!,
              }),
              language: s.languageCode,
              namespace: s.namespace,
            })),
          idempotencyKey,
          publishedAt: liveBase.publishedAt?.toISOString(),
          releaseId: liveBase.releaseId ?? null,
          ...(targetVariants.length > 0 ? { variants: unchangedVariants } : {}),
        };
      }
    }
  }

  // System validation issues (non-blocking)
  for (const e of entries) {
    if (!e.value.trim()) {
      await prisma.qualityIssue.create({
        data: {
          projectId,
          keyId: e.keyId,
          languageCode: e.languageCode,
          code: 'empty_target',
          severity: 'warning',
          message: `Empty value at publish (${e.namespace}.${e.identifier} / ${e.languageCode})`,
          status: 'open',
        },
      });
    }
  }

  const { manifestId, outboxId } = await prisma.$transaction(async (tx) => {
    const manifest = await tx.publicationManifest.upsert({
      where: { idempotencyKey },
      create: {
        projectId,
        version,
        status: 'pending',
        idempotencyKey,
        actorUserId: actor.userId || null,
        actorEmail: actor.userEmail || null,
        actorName: actor.userName || null,
        source: opts?.source || actor.source || 'dashboard',
        restoredFromId: opts?.restoredFromId || null,
        languages: langs,
        namespaces: nsNames,
        entryCount: entries.length,
        releaseId,
      },
      update: {
        status: 'pending',
        error: null,
        languages: langs,
        namespaces: nsNames,
        entryCount: entries.length,
        releaseId,
      },
    });

    // Replace entries on retry of same idempotency key
    await tx.publicationManifestEntry.deleteMany({ where: { manifestId: manifest.id } });
    if (entries.length) {
      // createMany in chunks
      const chunk = 200;
      for (let i = 0; i < entries.length; i += chunk) {
        const slice = entries.slice(i, i + chunk);
        await tx.publicationManifestEntry.createMany({
          data: slice.map((e) => ({
            manifestId: manifest.id,
            keyId: e.keyId,
            namespace: e.namespace,
            identifier: e.identifier,
            languageCode: e.languageCode,
            translationRevisionId: e.translationRevisionId,
            sourceRevisionId: e.sourceRevisionId,
            value: e.value,
            valueHash: e.valueHash,
          })),
        });
      }
    }

    await tx.publishEvent.create({
      data: {
        projectId,
        version,
        userId: actor.userId || null,
        userEmail: actor.userEmail || null,
        userName: actor.userName || null,
        source: opts?.source || actor.source || 'dashboard',
        languages: langs,
        namespaces: nsNames,
        slices: entries.length,
      },
    });

    const outbox = await enqueueOutbox(
      {
        type: 'publish.artifacts',
        projectId,
        aggregateType: 'PublicationManifest',
        aggregateId: manifest.id,
        payload: { manifestId: manifest.id },
        idempotencyKey: `outbox:publish.artifacts:${manifest.id}`,
      },
      tx,
    );

    return { manifestId: manifest.id, outboxId: outbox.id };
  });

  const processed = await processOutboxEvent(outboxId);
  const manifest = await prisma.publicationManifest.findUniqueOrThrow({
    where: { id: manifestId },
  });

  // ── VAR-03: publish resolved variant bundles (child -> parent -> Base)
  let variantSummaries: VariantPublishSummary[] | undefined;
  if (targetVariants.length > 0 && manifest.status === 'published') {
    const baseKeyIds = [...new Set(entries.map((e) => e.keyId))];
    const allVariantIds = new Set<string>();
    for (const v of targetVariants) {
      allVariantIds.add(v.id);
      if (v.parent && v.parent.archivedAt === null) {
        allVariantIds.add(v.parent.id);
      }
    }

    const overrideRows = baseKeyIds.length
      ? await prisma.variantOverride.findMany({
          where: {
            variantId: { in: [...allVariantIds] },
            keyId: { in: baseKeyIds },
            contentStatus: 'active',
            ...(onlyApproved ? { reviewStatus: 'approved' } : {}),
          },
          select: {
            variantId: true,
            keyId: true,
            languageCode: true,
            value: true,
          },
        })
      : [];

    const overrideMap = new Map<string, string>();
    for (const ov of overrideRows) {
      overrideMap.set(`${ov.variantId}::${ov.keyId}::${ov.languageCode}`, ov.value);
    }

    variantSummaries = [];
    for (const v of targetVariants) {
      const activeParentId = v.parent && v.parent.archivedAt === null ? v.parent.id : null;
      let overrideCount = 0;
      const variantEntries: EntryRow[] = entries.map((e) => {
        const childVal = overrideMap.get(`${v.id}::${e.keyId}::${e.languageCode}`);
        if (childVal !== undefined) {
          overrideCount += 1;
          return { ...e, value: childVal, valueHash: valueHash(childVal) };
        }
        if (activeParentId) {
          const parentVal = overrideMap.get(`${activeParentId}::${e.keyId}::${e.languageCode}`);
          if (parentVal !== undefined) {
            overrideCount += 1;
            return { ...e, value: parentVal, valueHash: valueHash(parentVal) };
          }
        }
        return e;
      });

      const variantIdempotencyKey = hashKey(['publish-variant', idempotencyKey, v.slug]);
      const { vManifestId, vOutboxId } = await prisma.$transaction(async (tx) => {
        const vManifest = await tx.publicationManifest.upsert({
          where: { idempotencyKey: variantIdempotencyKey },
          create: {
            projectId,
            version,
            variantSlug: v.slug,
            status: 'pending',
            idempotencyKey: variantIdempotencyKey,
            actorUserId: actor.userId || null,
            actorEmail: actor.userEmail || null,
            actorName: actor.userName || null,
            source: opts?.source || actor.source || 'dashboard',
            restoredFromId: opts?.restoredFromId || null,
            languages: langs,
            namespaces: nsNames,
            entryCount: variantEntries.length,
            releaseId,
          },
          update: {
            status: 'pending',
            error: null,
            languages: langs,
            namespaces: nsNames,
            entryCount: variantEntries.length,
            releaseId,
          },
        });

        await tx.publicationManifestEntry.deleteMany({ where: { manifestId: vManifest.id } });
        if (variantEntries.length) {
          const chunk = 200;
          for (let i = 0; i < variantEntries.length; i += chunk) {
            const slice = variantEntries.slice(i, i + chunk);
            await tx.publicationManifestEntry.createMany({
              data: slice.map((e) => ({
                manifestId: vManifest.id,
                keyId: e.keyId,
                namespace: e.namespace,
                identifier: e.identifier,
                languageCode: e.languageCode,
                translationRevisionId: e.translationRevisionId,
                sourceRevisionId: e.sourceRevisionId,
                value: e.value,
                valueHash: e.valueHash,
              })),
            });
          }
        }

        await tx.publishEvent.create({
          data: {
            projectId,
            version,
            variantSlug: v.slug,
            userId: actor.userId || null,
            userEmail: actor.userEmail || null,
            userName: actor.userName || null,
            source: opts?.source || actor.source || 'dashboard',
            languages: langs,
            namespaces: nsNames,
            slices: variantEntries.length,
          },
        });

        const vOutbox = await enqueueOutbox(
          {
            type: 'publish.artifacts',
            projectId,
            aggregateType: 'PublicationManifest',
            aggregateId: vManifest.id,
            payload: { manifestId: vManifest.id },
            idempotencyKey: `outbox:publish.artifacts:${vManifest.id}`,
          },
          tx,
        );

        return { vManifestId: vManifest.id, vOutboxId: vOutbox.id };
      });

      const vProcessed = await processOutboxEvent(vOutboxId);
      const vManifest = await prisma.publicationManifest.findUniqueOrThrow({
        where: { id: vManifestId },
      });

      variantSummaries.push({
        slug: v.slug,
        manifestId: vManifest.id,
        status: vManifest.status,
        entryCount: vManifest.entryCount,
        overrideCount,
        blobOk: vManifest.status === 'published' && vProcessed.ok,
        error: vManifest.error || (!vProcessed.ok ? vProcessed.error : undefined),
        publishedAt: vManifest.publishedAt?.toISOString(),
      });
    }
  }

  // Collect sample URLs from published catalog (Base only)
  const samples = await prisma.publishedCatalog.findMany({
    where: { projectId, version, variantSlug: '' },
    take: 6,
    orderBy: { publishedAt: 'desc' },
  });

  if (manifest.status === 'published') {
    void dispatchWebhooks(projectId, 'publish', {
      manifestId: manifest.id,
      version: manifest.version,
      languages: manifest.languages,
      namespaces: manifest.namespaces,
      entryCount: manifest.entryCount,
      restoredFromId: manifest.restoredFromId,
      releaseId: manifest.releaseId ?? null,
    });
  }

  return {
    manifestId,
    version: manifest.version,
    status: manifest.status,
    languages: manifest.languages,
    namespaces: manifest.namespaces,
    slices: samples.length || manifest.entryCount,
    entryCount: manifest.entryCount,
    blobOk: manifest.status === 'published' && processed.ok,
    // BUG-06: public /cdn URLs, never the internal storage URL (/api/cdn-files on fs).
    sampleUrls: samples
      .filter((s) => s.contentHash)
      .map((s) => ({
        tag: appCdnSliceUrl(projectId, version, s.languageCode, s.namespace),
        hash: appCdnSliceUrl(projectId, version, s.languageCode, s.namespace, {
          hash: s.contentHash!,
        }),
        language: s.languageCode,
        namespace: s.namespace,
      })),
    error: manifest.error || (!processed.ok ? processed.error : undefined),
    idempotencyKey,
    publishedAt: manifest.publishedAt?.toISOString(),
    releaseId: manifest.releaseId ?? null,
    ...(variantSummaries ? { variants: variantSummaries } : {}),
  };
}

/** Rebuild CDN + PublishedCatalog from manifest entry snapshots (idempotent). */
export async function materializeManifestArtifacts(manifestId: string) {
  const manifest = await prisma.publicationManifest.findUnique({
    where: { id: manifestId },
    include: { entries: true, project: { select: { referenceLng: true } } },
  });
  if (!manifest) throw new Error('Manifest not found');
  if (manifest.status === 'published') return;

  await prisma.publicationManifest.update({
    where: { id: manifestId },
    data: { status: 'processing' },
  });

  const { projectId, version, entries } = manifest;
  const variantSlug = manifest.variantSlug || '';
  const bySlice = new Map<string, Record<string, string>>();
  for (const e of entries) {
    const k = `${e.languageCode}::${e.namespace}`;
    let map = bySlice.get(k);
    if (!map) {
      map = {};
      bySlice.set(k, map);
    }
    map[e.identifier] = e.value;
  }

  let blobError: string | undefined;
  for (const [sliceKey, data] of bySlice) {
    const [languageCode, namespace] = sliceKey.split('::');
    let meta: Awaited<ReturnType<typeof putCdnSlice>> | null = null;
    try {
      meta = await putCdnSlice({ projectId, version, languageCode, namespace, data, variantSlug });
    } catch (e) {
      blobError = e instanceof Error ? e.message : 'blob failed';
      console.error('[manifest materialize blob]', blobError);
    }

    await prisma.publishedCatalog.upsert({
      where: {
        projectId_version_variantSlug_languageCode_namespace: {
          projectId,
          version,
          variantSlug,
          languageCode,
          namespace,
        },
      },
      create: {
        projectId,
        version,
        variantSlug,
        languageCode,
        namespace,
        data,
        blobUrl: meta?.tagUrl,
        blobHashUrl: meta?.hashUrl,
        contentHash: meta?.contentHash,
        bytes: meta?.bytes ?? Buffer.byteLength(JSON.stringify(data), 'utf8'),
      },
      update: {
        data,
        publishedAt: new Date(),
        blobUrl: meta?.tagUrl ?? undefined,
        blobHashUrl: meta?.hashUrl ?? undefined,
        contentHash: meta?.contentHash ?? undefined,
        bytes: meta?.bytes ?? Buffer.byteLength(JSON.stringify(data), 'utf8'),
      },
    });
  }

  // languages file
  let languagesUrl: string | undefined;
  try {
    const langCodes = [...new Set(entries.map((e) => e.languageCode))];
    const projectLangs = await prisma.projectLanguage.findMany({ where: { projectId } });
    const nameByCode = new Map(projectLangs.map((l) => [l.code, l.name || l.code]));
    const ref = manifest.project.referenceLng || 'en';
    const langPut = await putCdnLanguages({
      projectId,
      version,
      variantSlug,
      payload: {
        projectId,
        version,
        ...(variantSlug ? { variantSlug } : {}),
        referenceLng: ref,
        languages: langCodes.map((code) => ({
          code,
          name: nameByCode.get(code) || code,
          isSource: code === ref,
        })),
        publishedAt: new Date().toISOString(),
        manifestId,
      },
    });
    languagesUrl = langPut.url;
  } catch (e) {
    blobError = e instanceof Error ? e.message : 'languages blob failed';
  }

  if (blobError) {
    await prisma.publicationManifest.update({
      where: { id: manifestId },
      data: { status: 'failed', error: blobError },
    });
    void notifyPublishFailed(manifestId);
    throw new Error(blobError);
  }

  await prisma.publicationManifest.update({
    where: { id: manifestId },
    data: {
      status: 'published',
      publishedAt: new Date(),
      error: null,
    },
  });

  return { languagesUrl, slices: bySlice.size };
}

/**
 * Republish a prior manifest onto a version tag (default: same version).
 * Does NOT edit working-copy translations — only CDN/PublishedCatalog.
 */
export async function rollbackToManifest(
  manifestId: string,
  actor: PublishActor = {},
  targetVersion?: string,
): Promise<ManifestPublishResult> {
  const prior = await prisma.publicationManifest.findUnique({
    where: { id: manifestId },
    include: { entries: true },
  });
  if (!prior) throw new Error('Manifest not found');
  if (!prior.entries.length) throw new Error('Manifest has no entries');

  const version = targetVersion || prior.version;
  const variantSlug = prior.variantSlug || '';
  // SR-04: rollback onto a registered release tag keeps the release link (409 if archived).
  const releaseId = (await releaseScopeFor(prior.projectId, version))?.id ?? null;
  const idempotencyKey = hashKey([
    'rollback',
    prior.projectId,
    version,
    variantSlug,
    prior.id,
    String(Date.now()),
  ]);

  const { newManifestId, outboxId } = await prisma.$transaction(async (tx) => {
    const manifest = await tx.publicationManifest.create({
      data: {
        projectId: prior.projectId,
        version,
        variantSlug,
        status: 'pending',
        idempotencyKey,
        actorUserId: actor.userId || null,
        actorEmail: actor.userEmail || null,
        actorName: actor.userName || null,
        source: 'rollback',
        restoredFromId: prior.id,
        releaseId,
        languages: prior.languages,
        namespaces: prior.namespaces,
        entryCount: prior.entries.length,
        entries: {
          create: prior.entries.map((e) => ({
            keyId: e.keyId,
            namespace: e.namespace,
            identifier: e.identifier,
            languageCode: e.languageCode,
            translationRevisionId: e.translationRevisionId,
            sourceRevisionId: e.sourceRevisionId,
            value: e.value,
            valueHash: e.valueHash,
          })),
        },
      },
    });

    await tx.publishEvent.create({
      data: {
        projectId: prior.projectId,
        version,
        variantSlug,
        userId: actor.userId || null,
        userEmail: actor.userEmail || null,
        userName: actor.userName || null,
        source: 'dashboard',
        languages: prior.languages,
        namespaces: prior.namespaces,
        slices: prior.entries.length,
      },
    });

    const outbox = await enqueueOutbox(
      {
        type: 'publish.artifacts',
        projectId: prior.projectId,
        aggregateType: 'PublicationManifest',
        aggregateId: manifest.id,
        payload: { manifestId: manifest.id },
        idempotencyKey: `outbox:publish.artifacts:${manifest.id}`,
      },
      tx,
    );

    return { newManifestId: manifest.id, outboxId: outbox.id };
  });

  const processed = await processOutboxEvent(outboxId);
  const manifest = await prisma.publicationManifest.findUniqueOrThrow({
    where: { id: newManifestId },
  });

  return {
    manifestId: manifest.id,
    version: manifest.version,
    status: manifest.status,
    languages: manifest.languages,
    namespaces: manifest.namespaces,
    slices: manifest.entryCount,
    entryCount: manifest.entryCount,
    blobOk: manifest.status === 'published' && processed.ok,
    sampleUrls: [],
    idempotencyKey,
    error: manifest.error || (!processed.ok ? processed.error : undefined),
    publishedAt: manifest.publishedAt?.toISOString(),
    releaseId: manifest.releaseId ?? null,
    ...(manifest.variantSlug ? { variantSlug: manifest.variantSlug } : {}),
  };
}

/** Restore a translation revision into the working copy (creates new revision with origin=restore). */
export async function restoreTranslationRevision(revisionId: string, actor: PublishActor = {}) {
  const rev = await prisma.translationRevision.findUnique({ where: { id: revisionId } });
  if (!rev) throw new Error('Revision not found');
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: rev.projectId },
    select: { referenceLng: true },
  });
  const { writeTranslationValue } = await import('@/lib/revisions');
  return writeTranslationValue({
    projectId: rev.projectId,
    keyId: rev.keyId,
    languageCode: rev.languageCode,
    value: rev.value,
    origin: 'restore',
    referenceLng: project.referenceLng || 'en',
    actor: { userId: actor.userId, email: actor.userEmail },
    skipIfUnchanged: false,
  });
}
