import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit-log';
import { checkUpload, parseRect, screenshotPath } from '@/lib/editor-v2/screenshots';
import { FormatParseError } from '@/lib/formats/types';
import { readZip, ZipReadError, type ZipEntry } from '@/lib/formats/zip-safe';
import { getLimits, isUnlimited, limitMessage } from '@/lib/limits';
import { valueHash } from '@/lib/revisions';
import { checkWriteBudget } from '@/lib/write-limits';
import { putScreenshot } from '@/lib/screenshot-storage';
import { exchangeGlossary } from '@/lib/tm-glossary/glossary-service';
import { exchangeTm } from '@/lib/tm-glossary/tm-service';
import {
  BACKUP_FILES,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_FILES,
  MAX_BACKUP_KEYS,
  checkBackupManifest,
  type BackupKey,
  type BackupLanguage,
  type BackupManifest,
  type BackupProject,
  type BackupTranslation,
} from './format';
import {
  BackupVariantsInvalid,
  VARIANTS_FILE,
  readBackupVariants,
  variantsInRestoreOrder,
  type BackupVariant,
} from './variants';

/**
 * P2-13: restore a backup zip as a NEW project in the caller's organization. Nothing that already
 * exists is changed or overwritten. Translation history starts again: every restored value gets
 * revision 1 with origin "restore". Glossary and translation memory go through the P2-11 importers.
 * If a step fails after the project was created, the new project is deleted again.
 */

export type RestoreActor = { userId: string | null; email: string | null };

export type RestoreCounts = {
  languages: number;
  namespaces: number;
  keys: number;
  translations: number;
  glossaryTerms: number;
  tmEntries: number;
  screenshots: number;
};

export type RestoreFailure = {
  ok: false;
  status: 400 | 403 | 413 | 422 | 500;
  code: string;
  error: string;
};

export type RestoreResult =
  | {
      ok: true;
      projectId: string;
      name: string;
      schemaVersion: number;
      counts: RestoreCounts;
      warnings: string[];
    }
  | RestoreFailure;

const LANG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,34}$/;
const CONTENT = new Set(['active', 'draft']);
const REVIEW = new Set(['unreviewed', 'approved', 'rejected']);
const ORIGIN = new Set(['human', 'ai', 'sync', 'import', 'restore', 'system', 'memory']);
const CHUNK = 1000;

class Invalid extends Error {}

const fail = (status: RestoreFailure['status'], code: string, error: string): RestoreFailure => ({
  ok: false,
  status,
  code,
  error,
});

function str(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Invalid(`The backup has an invalid ${what}.`);
  }
  return value;
}

function optStr(value: unknown, what: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new Invalid(`The backup has an invalid ${what}.`);
  }
  return value;
}

function lang(value: unknown): string {
  if (typeof value !== 'string' || !LANG.test(value)) {
    throw new Invalid('The backup has an invalid language code.');
  }
  return value;
}

function optInt(value: unknown, what: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1_000_000) {
    throw new Invalid(`The backup has an invalid ${what}.`);
  }
  return value;
}

function optJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'object') throw new Invalid('The backup has invalid project settings.');
  return value as Prisma.InputJsonValue;
}

function parseJson(entry: ZipEntry | undefined, name: string): unknown {
  if (!entry) throw new Invalid(`The backup has no ${name}.`);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes));
  } catch {
    throw new Invalid(`${name} in the backup is not valid JSON.`);
  }
}

/** project.json → checked settings. */
export function readBackupProject(raw: unknown): BackupProject {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Invalid('project.json in the backup is not valid.');
  }
  const p = raw as Record<string, unknown>;
  if (!Array.isArray(p.languages) || p.languages.length > 500) {
    throw new Invalid('The backup has an invalid language list.');
  }
  const seen = new Set<string>();
  const languages: BackupLanguage[] = p.languages.map((item) => {
    const l = (item ?? {}) as Record<string, unknown>;
    const code = lang(l.code);
    if (seen.has(code)) throw new Invalid(`The backup lists language ${code} twice.`);
    seen.add(code);
    return {
      code,
      name: optStr(l.name, 'language name', 200),
      isSource: l.isSource === true,
      reviewRequired: typeof l.reviewRequired === 'boolean' ? l.reviewRequired : null,
    };
  });
  if (!Array.isArray(p.namespaces) || p.namespaces.length > 10_000) {
    throw new Invalid('The backup has an invalid namespace list.');
  }
  const namespaces = [...new Set(p.namespaces.map((n) => str(n, 'namespace', 200)))];
  return {
    name: str(p.name, 'project name', 200),
    description: optStr(p.description, 'project description', 10_000),
    referenceLng: lang(p.referenceLng),
    sourceLanguage: lang(p.sourceLanguage),
    qualityConfig: optJson(p.qualityConfig) ?? null,
    autoTranslateConfig: optJson(p.autoTranslateConfig) ?? null,
    styleGuide: optJson(p.styleGuide) ?? null,
    reviewQueueThreshold: optInt(p.reviewQueueThreshold, 'review threshold'),
    languages,
    namespaces,
  };
}

/** keys.json → checked keys. Screenshot links must point at a screenshot in the manifest. */
export function readBackupKeys(raw: unknown, screenshotIds: ReadonlySet<string>): BackupKey[] {
  if (!Array.isArray(raw)) throw new Invalid('keys.json in the backup is not valid.');
  if (raw.length > MAX_BACKUP_KEYS) {
    throw new Invalid(`The backup has more than ${MAX_BACKUP_KEYS} keys.`);
  }
  const seen = new Set<string>();
  return raw.map((item) => {
    const k = (item ?? {}) as Record<string, unknown>;
    const namespace = str(k.namespace, 'namespace', 200);
    const key = str(k.key, 'key', 1000);
    const id = `${namespace}\0${key}`;
    if (seen.has(id)) throw new Invalid(`The backup lists key ${namespace}:${key} twice.`);
    seen.add(id);
    if (!Array.isArray(k.translations) || !Array.isArray(k.screenshots)) {
      throw new Invalid('The backup has an invalid key.');
    }
    const tags = Array.isArray(k.tags) ? k.tags : [];
    if (tags.length > 100) throw new Invalid('The backup has an invalid tag list.');
    const langs = new Set<string>();
    const translations: BackupTranslation[] = k.translations.map((t0) => {
      const t = (t0 ?? {}) as Record<string, unknown>;
      const language = lang(t.language);
      if (langs.has(language)) {
        throw new Invalid(`Key ${namespace}:${key} has language ${language} twice.`);
      }
      langs.add(language);
      if (typeof t.value !== 'string') throw new Invalid('The backup has an invalid value.');
      return {
        language,
        value: t.value,
        contentStatus: CONTENT.has(String(t.contentStatus)) ? String(t.contentStatus) : 'active',
        reviewStatus: REVIEW.has(String(t.reviewStatus)) ? String(t.reviewStatus) : 'unreviewed',
        reviewReason: optStr(t.reviewReason, 'reject reason', 10_000),
        origin: ORIGIN.has(String(t.origin)) ? String(t.origin) : 'restore',
        stale: t.stale === true,
      };
    });
    const screenshots = k.screenshots.map((s0) => {
      const s = (s0 ?? {}) as Record<string, unknown>;
      if (typeof s.id !== 'string' || !screenshotIds.has(s.id)) {
        throw new Invalid('The backup links a screenshot that is not in it.');
      }
      return { id: s.id, rect: s.rect ?? null };
    });
    return {
      namespace,
      key,
      description: optStr(k.description, 'key description', 10_000),
      maxLength: optInt(k.maxLength, 'max length'),
      tags: tags.map((tag) => str(tag, 'tag', 200)),
      translations,
      screenshots,
    };
  });
}

function chunks<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';

export type UnpackedBackup = {
  manifest: BackupManifest;
  project: BackupProject;
  keys: BackupKey[];
  glossary: string | null;
  tm: string | null;
  images: Map<string, { bytes: Uint8Array; type: ImageType; width: number; height: number }>;
  /** Content Variants (REL-01); empty for backups made before variants.json existed. */
  variants: BackupVariant[];
};

/** Unzip and check everything before anything is written. */
export function unpackBackup(bytes: Uint8Array): UnpackedBackup | RestoreFailure {
  if (bytes.length > MAX_BACKUP_BYTES) {
    return fail(413, 'too_large', 'The backup is larger than 100 MB.');
  }
  let entries: ZipEntry[];
  try {
    entries = readZip(bytes, { maxFiles: MAX_BACKUP_FILES, maxUncompressed: MAX_BACKUP_BYTES });
  } catch (error) {
    if (error instanceof ZipReadError) {
      if (error.code === 'too_large') {
        return fail(413, error.code, 'The unpacked backup is larger than 100 MB.');
      }
      if (error.code === 'too_many_files') {
        return fail(413, error.code, 'The backup has more than 5000 files.');
      }
      return fail(400, error.code, error.message);
    }
    throw error;
  }
  const byName = new Map<string, ZipEntry>();
  for (const entry of entries) {
    if (byName.has(entry.name)) {
      return fail(400, 'duplicate_entry', 'The backup contains the same file twice.');
    }
    byName.set(entry.name, entry);
  }
  try {
    const check = checkBackupManifest(
      parseJson(byName.get(BACKUP_FILES.manifest), 'manifest.json'),
    );
    if (!check.ok) return fail(422, check.code, check.error);
    const manifest = check.manifest;
    const images: UnpackedBackup['images'] = new Map();
    for (const item of manifest.screenshots as unknown[]) {
      const shot = (item ?? {}) as Record<string, unknown>;
      if (typeof shot.id !== 'string' || typeof shot.file !== 'string' || images.has(shot.id)) {
        throw new Invalid('The backup manifest lists an invalid screenshot.');
      }
      const entry = byName.get(shot.file);
      if (!shot.file.startsWith(BACKUP_FILES.screenshotDir) || !entry) {
        throw new Invalid('A screenshot listed in the backup is missing.');
      }
      const upload = checkUpload(entry.bytes);
      if (!upload.ok) {
        throw new Invalid(
          'A screenshot in the backup is not a PNG, JPEG or WebP image up to 5 MB.',
        );
      }
      images.set(shot.id, {
        bytes: entry.bytes,
        type: upload.info.type,
        width: upload.info.width,
        height: upload.info.height,
      });
    }
    const project = readBackupProject(parseJson(byName.get(BACKUP_FILES.project), 'project.json'));
    const keys = readBackupKeys(
      parseJson(byName.get(BACKUP_FILES.keys), 'keys.json'),
      new Set(images.keys()),
    );
    const text = (name: string) => {
      const entry = byName.get(name);
      if (!entry) return null;
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(entry.bytes);
      } catch {
        throw new Invalid(`${name} in the backup is not UTF-8 text.`);
      }
    };
    const variantsText = text(VARIANTS_FILE);
    let variants: BackupVariant[] = [];
    if (variantsText !== null) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(variantsText);
      } catch {
        throw new Invalid(VARIANTS_FILE + ' in the backup is not valid JSON.');
      }
      try {
        variants = readBackupVariants(parsed);
      } catch (error) {
        if (error instanceof BackupVariantsInvalid) throw new Invalid(error.message);
        throw error;
      }
    }
    return {
      manifest,
      project,
      keys,
      glossary: text(BACKUP_FILES.glossary),
      tm: text(BACKUP_FILES.tm),
      images,
      variants,
    };
  } catch (error) {
    if (error instanceof Invalid) return fail(400, 'invalid_backup', error.message);
    throw error;
  }
}

const keyRef = (namespaceId: string | undefined, identifier: string) =>
  `${namespaceId}\0${identifier}`;

async function writeCore(
  organizationId: string,
  data: UnpackedBackup,
  name: string,
  actor: RestoreActor,
) {
  const { project, keys } = data;
  return prisma.$transaction(
    async (tx) => {
      const created = await tx.project.create({
        data: {
          name,
          description: project.description,
          organizationId,
          referenceLng: project.referenceLng,
          sourceLanguage: project.sourceLanguage,
          qualityConfig: optJson(project.qualityConfig),
          autoTranslateConfig: optJson(project.autoTranslateConfig),
          styleGuide: optJson(project.styleGuide),
          reviewQueueThreshold: project.reviewQueueThreshold,
        },
        select: { id: true },
      });
      const projectId = created.id;
      // A translation in a language the list does not name still gets its language row.
      const languageCodes = new Set(project.languages.map((l) => l.code));
      const extra = new Set<string>();
      for (const key of keys) {
        for (const t of key.translations) if (!languageCodes.has(t.language)) extra.add(t.language);
      }
      await tx.projectLanguage.createMany({
        data: [
          ...project.languages.map((l) => ({
            projectId,
            code: l.code,
            name: l.name,
            isSource: l.isSource,
            reviewRequired: l.reviewRequired,
          })),
          ...[...extra].map((code) => ({ projectId, code, name: code, isSource: false })),
        ],
      });

      const nsNames = [...new Set([...project.namespaces, ...keys.map((k) => k.namespace)])];
      const nsIds = new Map<string, string>();
      for (const part of chunks(nsNames)) {
        const rows = await tx.namespace.createManyAndReturn({
          data: part.map((n) => ({ projectId, name: n })),
          select: { id: true, name: true },
        });
        for (const row of rows) nsIds.set(row.name, row.id);
      }

      const keyIds = new Map<string, string>();
      for (const part of chunks(keys)) {
        const rows = await tx.key.createManyAndReturn({
          data: part.map((k) => ({
            namespaceId: nsIds.get(k.namespace) as string,
            identifier: k.key,
            description: k.description,
            maxLength: k.maxLength,
            tags: k.tags,
          })),
          select: { id: true, identifier: true, namespaceId: true },
        });
        for (const row of rows) keyIds.set(keyRef(row.namespaceId, row.identifier), row.id);
      }
      const keyId = (k: BackupKey) => keyIds.get(keyRef(nsIds.get(k.namespace), k.key)) as string;

      const ref = project.referenceLng;
      const actorData = { actorUserId: actor.userId, actorEmail: actor.email };
      // Source text first (revision 1), so targets point at it.
      const sourceRev = new Map<string, string>();
      const sources = keys.flatMap((k) =>
        k.translations.filter((t) => t.language === ref).map((t) => ({ k, t })),
      );
      for (const part of chunks(sources)) {
        const rows = await tx.sourceRevision.createManyAndReturn({
          data: part.map(({ k, t }) => ({
            projectId,
            keyId: keyId(k),
            languageCode: t.language,
            revision: 1,
            value: t.value,
            valueHash: valueHash(t.value),
            origin: 'restore',
            ...actorData,
          })),
          select: { id: true, keyId: true },
        });
        for (const row of rows) sourceRev.set(row.keyId, row.id);
      }

      const all = keys.flatMap((k) => k.translations.map((t) => ({ t, id: keyId(k) })));
      for (const part of chunks(all)) {
        const rows = await tx.translation.createManyAndReturn({
          data: part.map(({ t, id }) => ({
            keyId: id,
            languageCode: t.language,
            value: t.value,
            isReference: t.language === ref,
            contentStatus: t.contentStatus,
            reviewStatus: t.reviewStatus,
            reviewReason: t.reviewReason,
            origin: t.origin,
            stale: t.stale,
            basedOnSourceRevisionId: sourceRev.get(id) ?? null,
          })),
          select: { id: true, keyId: true, languageCode: true },
        });
        const byKeyLang = new Map(rows.map((r) => [keyRef(r.keyId, r.languageCode), r.id]));
        await tx.translationRevision.createMany({
          data: part.map(({ t, id }) => ({
            projectId,
            keyId: id,
            translationId: byKeyLang.get(keyRef(id, t.language)) as string,
            languageCode: t.language,
            revision: 1,
            value: t.value,
            valueHash: valueHash(t.value),
            origin: 'restore',
            sourceRevisionId: sourceRev.get(id) ?? null,
            ...actorData,
          })),
        });
      }
      // Point every head at its revision; an approved value is approved at that revision.
      await tx.$executeRaw`
        UPDATE "Translation" t
        SET "currentRevisionId" = r.id,
            "approvedRevisionId" = CASE WHEN t."reviewStatus" = 'approved' THEN r.id ELSE NULL END
        FROM "TranslationRevision" r
        WHERE r."translationId" = t.id AND r."projectId" = ${projectId}
      `;
      return { projectId, translations: all.length, keyIds, nsIds };
    },
    { timeout: 10 * 60_000, maxWait: 10_000 },
  );
}

/** Restore a backup zip as a new project in organizationId. */
export async function restoreProjectBackup(input: {
  organizationId: string;
  bytes: Uint8Array;
  actor: RestoreActor;
  name?: string | null;
}): Promise<RestoreResult> {
  const data = unpackBackup(input.bytes);
  if ('ok' in data) return data;

  const { maxProjects } = getLimits();
  if (!isUnlimited(maxProjects)) {
    const count = await prisma.project.count({ where: { organizationId: input.organizationId } });
    if (count >= maxProjects) {
      return fail(403, 'project_limit', limitMessage('Project', maxProjects, 'LIMIT_MAX_PROJECTS'));
    }
  }

  // The same instance limits as a normal write (LIMIT_MAX_KEYS, _LANGUAGES, _NAMESPACES, value size).
  const budget = await checkWriteBudget({
    orgId: input.organizationId,
    newKeyCount: data.keys.length,
    values: data.keys.flatMap((k) => k.translations.map((t) => t.value)),
  });
  if (budget) return fail(budget.status === 413 ? 413 : 403, budget.code, budget.message);
  const limits = getLimits();
  const languageCount = new Set([
    ...data.project.languages.map((l) => l.code),
    ...data.keys.flatMap((k) => k.translations.map((t) => t.language)),
  ]).size;
  if (!isUnlimited(limits.maxLanguages) && languageCount > limits.maxLanguages) {
    return fail(
      403,
      'language_limit',
      limitMessage('Language', limits.maxLanguages, 'LIMIT_MAX_LANGUAGES'),
    );
  }
  const namespaceCount = new Set([...data.project.namespaces, ...data.keys.map((k) => k.namespace)])
    .size;
  if (!isUnlimited(limits.maxNamespaces) && namespaceCount > limits.maxNamespaces) {
    return fail(
      403,
      'namespace_limit',
      limitMessage('Namespace', limits.maxNamespaces, 'LIMIT_MAX_NAMESPACES'),
    );
  }

  const name = (input.name || '').trim().slice(0, 200) || data.project.name;
  const core = await writeCore(input.organizationId, data, name, input.actor);
  const { projectId } = core;
  const warnings: string[] = [];
  try {
    // Screenshots: stored under the new project, then linked to their keys.
    const shotIds = new Map<string, string>();
    for (const [backupId, image] of data.images) {
      const row = await prisma.screenshot.create({
        data: {
          projectId,
          path: '',
          width: image.width,
          height: image.height,
          contentType: image.type,
          bytes: image.bytes.length,
          createdBy: input.actor.userId,
        },
        select: { id: true },
      });
      const stored = await putScreenshot(
        screenshotPath(projectId, row.id, image.type),
        image.bytes,
        image.type,
      );
      await prisma.screenshot.update({ where: { id: row.id }, data: { path: stored } });
      shotIds.set(backupId, row.id);
    }
    const links = data.keys.flatMap((k) =>
      k.screenshots.map((s) => {
        const rect = parseRect(s.rect);
        return {
          keyId: core.keyIds.get(keyRef(core.nsIds.get(k.namespace), k.key)) as string,
          screenshotId: shotIds.get(s.id) as string,
          ...(rect && !('error' in rect) ? { rect: rect as Prisma.InputJsonValue } : {}),
        };
      }),
    );
    for (const part of chunks(links)) {
      await prisma.keyScreenshot.createMany({ data: part, skipDuplicates: true });
    }

    // Content Variants: root variants first, then children, so parentId always points at a
    // variant that already exists. Parents are remapped from slugs to the new ids.
    if (data.variants.length) {
      await prisma.$transaction(
        async (tx) => {
          const variantIds = new Map<string, string>();
          for (const v of variantsInRestoreOrder(data.variants)) {
            const parentId = v.parent === null ? null : variantIds.get(v.parent);
            if (parentId === undefined) {
              throw new Invalid(
                'Content variant ' +
                  v.slug +
                  ' names parent ' +
                  v.parent +
                  ', which is not in the backup.',
              );
            }
            const created = await tx.variant.create({
              data: {
                projectId,
                slug: v.slug,
                name: v.name,
                parentId,
                terminologyInstruction: v.terminologyInstruction,
                archivedAt: v.archivedAt ? new Date(v.archivedAt) : null,
              },
              select: { id: true },
            });
            variantIds.set(v.slug, created.id);
            for (const part of chunks(v.glossaryTerms)) {
              await tx.variantGlossaryTerm.createMany({
                data: part.map((t) => ({ variantId: created.id, ...t })),
              });
            }
            const overrides: {
              variantId: string;
              keyId: string;
              languageCode: string;
              value: string;
              contentStatus: string;
              reviewStatus: string;
              origin: string;
              stale: boolean;
            }[] = [];
            let skipped = 0;
            for (const o of v.overrides) {
              const keyId = core.keyIds.get(keyRef(core.nsIds.get(o.namespace), o.key));
              if (!keyId) {
                skipped += 1;
                continue;
              }
              overrides.push({
                variantId: created.id,
                keyId,
                languageCode: o.language,
                value: o.value,
                contentStatus: o.contentStatus,
                reviewStatus: o.reviewStatus,
                origin: o.origin,
                stale: o.stale,
              });
            }
            if (skipped) {
              warnings.push(
                skipped +
                  ' override(s) of content variant ' +
                  v.slug +
                  ' point at keys that are not in the backup and were left out.',
              );
            }
            for (const part of chunks(overrides)) {
              await tx.variantOverride.createMany({ data: part });
            }
          }
        },
        { timeout: 10 * 60_000, maxWait: 10_000 },
      );
    }

    let glossaryTerms = 0;
    if (data.glossary && data.glossary.trim()) {
      const g = await exchangeGlossary({
        organizationId: input.organizationId,
        projectId,
        content: data.glossary,
        format: 'csv',
        mode: 'import',
        conflict: 'overwrite',
        actor: input.actor,
        via: 'dashboard',
      });
      glossaryTerms = (g?.created ?? 0) + (g?.updated ?? 0);
      if (g?.unmappedLanguages.length) {
        warnings.push(
          `Glossary terms in languages the project does not have were left out: ${g.unmappedLanguages.join(', ')}.`,
        );
      }
    }
    let tmEntries = 0;
    if (data.tm && data.tm.trim()) {
      const t = await exchangeTm({
        organizationId: input.organizationId,
        projectId,
        content: data.tm,
        mode: 'import',
        conflict: 'overwrite',
        actor: input.actor,
        via: 'dashboard',
      });
      tmEntries = (t?.created ?? 0) + (t?.updated ?? 0);
      if (t?.unmappedLanguages.length) {
        warnings.push(
          `Translation memory in languages the project does not have was left out: ${t.unmappedLanguages.join(', ')}.`,
        );
      }
    }
    const languages = await prisma.projectLanguage.count({ where: { projectId } });
    const counts: RestoreCounts = {
      languages,
      namespaces: core.nsIds.size,
      keys: data.keys.length,
      translations: core.translations,
      glossaryTerms,
      tmEntries,
      screenshots: shotIds.size,
    };
    await writeAuditLog({
      action: 'project.backup.restore',
      actorUserId: input.actor.userId,
      actorEmail: input.actor.email,
      targetName: name,
      meta: {
        projectId,
        schemaVersion: data.manifest.schemaVersion,
        exportedAt: String(data.manifest.exportedAt ?? ''),
        counts,
      },
    });
    return {
      ok: true,
      projectId,
      name,
      schemaVersion: data.manifest.schemaVersion,
      counts,
      warnings,
    };
  } catch (error) {
    // Undo: the project is new, so deleting it removes only what this restore wrote.
    await prisma.project.delete({ where: { id: projectId } }).catch(() => undefined);
    if (error instanceof FormatParseError) {
      return fail(400, 'invalid_backup', `The backup could not be restored: ${error.message}`);
    }
    console.error('[project-backup/restore]', error instanceof Error ? error.message : 'error');
    return fail(500, 'restore_failed', 'The backup could not be restored. Nothing was kept.');
  }
}
