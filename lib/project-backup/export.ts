import prisma from '@/lib/prisma';
import { writeZip } from '@/lib/formats/zip-safe';
import { readScreenshot } from '@/lib/screenshot-storage';
import { exportProjectGlossary } from '@/lib/tm-glossary/glossary-service';
import { exportProjectTmx } from '@/lib/tm-glossary/tm-service';
import {
  BACKUP_EXCLUDED,
  BACKUP_FILES,
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_FILES,
  MAX_BACKUP_KEYS,
  backupFilename,
  screenshotFile,
  type BackupKey,
  type BackupManifest,
  type BackupProject,
  type BackupScreenshot,
} from './format';
import type { BackupVariant } from './variants';

export type BackupResult =
  | { ok: true; filename: string; bytes: Uint8Array; manifest: BackupManifest }
  | { ok: false; status: 404 | 413; error: string };

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n');

const tooLarge = (): BackupResult => ({
  ok: false,
  status: 413,
  error: 'The project is larger than a backup can hold (100 MB, 5000 files, 100000 keys).',
});

/**
 * P2-13: the whole project as one zip (see ./format.ts). Glossary and translation memory use the
 * P2-11 CSV and TMX writers. Only rows of this project are read; nothing secret is selected.
 */
export async function buildProjectBackup(
  organizationId: string,
  projectId: string,
  now: Date = new Date(),
): Promise<BackupResult> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    select: {
      name: true,
      description: true,
      referenceLng: true,
      sourceLanguage: true,
      qualityConfig: true,
      autoTranslateConfig: true,
      styleGuide: true,
      reviewQueueThreshold: true,
      languages: {
        select: { code: true, name: true, isSource: true, reviewRequired: true },
        orderBy: { code: 'asc' },
      },
      namespaces: { select: { name: true }, orderBy: { name: 'asc' } },
    },
  });
  if (!project) return { ok: false, status: 404, error: 'Not found' };

  const keyCount = await prisma.key.count({ where: { namespace: { projectId } } });
  if (keyCount > MAX_BACKUP_KEYS) return tooLarge();

  const [keys, screenshots, glossary, tm, glossaryTerms, tmEntries] = await Promise.all([
    prisma.key.findMany({
      where: { namespace: { projectId } },
      orderBy: [{ namespace: { name: 'asc' } }, { identifier: 'asc' }],
      select: {
        identifier: true,
        description: true,
        maxLength: true,
        tags: true,
        namespace: { select: { name: true } },
        translations: {
          orderBy: { languageCode: 'asc' },
          select: {
            languageCode: true,
            value: true,
            contentStatus: true,
            reviewStatus: true,
            reviewReason: true,
            origin: true,
            stale: true,
          },
        },
        screenshots: {
          orderBy: { createdAt: 'asc' },
          select: { screenshotId: true, rect: true },
        },
      },
    }),
    prisma.screenshot.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, path: true, contentType: true, width: true, height: true, bytes: true },
    }),
    exportProjectGlossary(organizationId, projectId, 'csv'),
    exportProjectTmx(organizationId, projectId),
    prisma.glossaryTerm.count({ where: { projectId } }),
    prisma.translationMemoryEntry.count({ where: { organizationId, projectId } }),
  ]);
  if (!glossary || !tm) return { ok: false, status: 404, error: 'Not found' };
  if (screenshots.length + 6 > MAX_BACKUP_FILES) return tooLarge();

  const variantRows = await prisma.variant.findMany({
    where: { projectId },
    orderBy: [{ slug: 'asc' }],
    select: {
      slug: true,
      name: true,
      terminologyInstruction: true,
      archivedAt: true,
      parent: { select: { slug: true } },
      glossaryTerms: {
        orderBy: [{ sourceTerm: 'asc' }, { languageCode: 'asc' }],
        select: {
          sourceTerm: true,
          languageCode: true,
          targetTerm: true,
          kind: true,
          caseSensitive: true,
          notes: true,
          enabled: true,
        },
      },
      overrides: {
        orderBy: [
          { key: { namespace: { name: 'asc' } } },
          { key: { identifier: 'asc' } },
          { languageCode: 'asc' },
        ],
        select: {
          languageCode: true,
          value: true,
          contentStatus: true,
          reviewStatus: true,
          origin: true,
          stale: true,
          key: { select: { identifier: true, namespace: { select: { name: true } } } },
        },
      },
    },
  });
  // Roots first, then children; parents are named by slug so no database id is written.
  const orderedVariants = [
    ...variantRows.filter((v) => !v.parent),
    ...variantRows.filter((v) => v.parent),
  ];
  const backupVariants: BackupVariant[] = orderedVariants.map((v) => ({
    slug: v.slug,
    name: v.name,
    parent: v.parent?.slug ?? null,
    terminologyInstruction: v.terminologyInstruction,
    archivedAt: v.archivedAt ? v.archivedAt.toISOString() : null,
    glossaryTerms: v.glossaryTerms.map((t) => ({
      sourceTerm: t.sourceTerm,
      languageCode: t.languageCode,
      targetTerm: t.targetTerm,
      kind: t.kind,
      caseSensitive: t.caseSensitive,
      notes: t.notes,
      enabled: t.enabled,
    })),
    overrides: v.overrides.map((o) => ({
      namespace: o.key.namespace.name,
      key: o.key.identifier,
      language: o.languageCode,
      value: o.value,
      contentStatus: o.contentStatus,
      reviewStatus: o.reviewStatus,
      origin: o.origin,
      stale: o.stale,
    })),
  }));
  const declaredImageBytes = screenshots.reduce((sum, row) => sum + row.bytes, 0);
  if (declaredImageBytes > MAX_BACKUP_BYTES) return tooLarge();

  let total = 0;
  // Screenshots get archive ids, so storage paths and database ids never leave the server.
  const shotIds = new Map<string, string>();
  const shotEntries: BackupScreenshot[] = [];
  const shotFiles: { name: string; data: Uint8Array }[] = [];
  let missingScreenshots = 0;
  for (const row of screenshots) {
    const data = await readScreenshot(row.path);
    if (!data) {
      missingScreenshots += 1;
      continue;
    }
    const id = String(shotEntries.length + 1);
    const file = screenshotFile(shotEntries.length, row.contentType);
    shotIds.set(row.id, id);
    shotEntries.push({
      id,
      file,
      contentType: row.contentType,
      width: row.width,
      height: row.height,
    });
    shotFiles.push({ name: file, data });
    total += data.length;
    if (total > MAX_BACKUP_BYTES) return tooLarge();
  }

  let translations = 0;
  const backupKeys: BackupKey[] = keys.map((key) => {
    translations += key.translations.length;
    return {
      namespace: key.namespace.name,
      key: key.identifier,
      description: key.description,
      maxLength: key.maxLength,
      tags: key.tags,
      translations: key.translations.map((t) => ({
        language: t.languageCode,
        value: t.value,
        contentStatus: t.contentStatus,
        reviewStatus: t.reviewStatus,
        reviewReason: t.reviewReason,
        origin: t.origin,
        stale: t.stale,
      })),
      screenshots: key.screenshots
        .filter((link) => shotIds.has(link.screenshotId))
        .map((link) => ({ id: shotIds.get(link.screenshotId) as string, rect: link.rect ?? null })),
    };
  });

  const settings: BackupProject = {
    name: project.name,
    description: project.description,
    referenceLng: project.referenceLng,
    sourceLanguage: project.sourceLanguage,
    qualityConfig: project.qualityConfig ?? null,
    autoTranslateConfig: project.autoTranslateConfig ?? null,
    styleGuide: project.styleGuide ?? null,
    reviewQueueThreshold: project.reviewQueueThreshold,
    languages: project.languages,
    namespaces: project.namespaces.map((ns) => ns.name),
  };

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    project: { name: project.name },
    counts: {
      languages: settings.languages.length,
      namespaces: settings.namespaces.length,
      keys: backupKeys.length,
      translations,
      glossaryTerms,
      tmEntries,
      screenshots: shotEntries.length,
    },
    screenshots: shotEntries,
    excluded: BACKUP_EXCLUDED,
  };
  if (missingScreenshots) manifest.missingScreenshots = missingScreenshots;

  const files: { name: string; data: Uint8Array }[] = [
    { name: BACKUP_FILES.manifest, data: json(manifest) },
    { name: BACKUP_FILES.project, data: json(settings) },
    { name: BACKUP_FILES.keys, data: json(backupKeys) },
    { name: BACKUP_FILES.glossary, data: new TextEncoder().encode(glossary.body) },
    { name: BACKUP_FILES.tm, data: new TextEncoder().encode(tm.xml) },
    { name: BACKUP_FILES.variants, data: json({ variants: backupVariants }) },
  ];
  for (const file of files) total += file.data.length;
  if (total > MAX_BACKUP_BYTES) return tooLarge();
  files.push(...shotFiles);

  return {
    ok: true,
    filename: backupFilename(project.name, now),
    bytes: writeZip(files),
    manifest,
  };
}
