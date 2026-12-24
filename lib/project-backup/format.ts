/**
 * P2-13: project backup archive (zip) — layout, schema version and limits.
 *
 * A backup is one zip with:
 * - manifest.json            format id, schemaVersion, exportedAt, counts, the list of what is left out
 * - project.json             settings: name, description, languages, namespaces, quality/auto-translate
 *                            config, style guide, review threshold
 * - keys.json                keys (description, max length, tags), translations with their state
 *                            (draft/active, review status, reject reason, origin, stale) and screenshot links
 * - glossary.csv             the P2-11 glossary CSV (every GlossaryTerm column)
 * - translation-memory.tmx   the P2-11 TMX 1.4 of the project's own translation memory
 * - screenshots/<id>.<ext>   the screenshot images (PNG, JPEG, WebP)
 * - variants.json            Content Variants: variants (parent by slug), their glossary terms and
 *                            overrides (REL-01; absent in backups made before 2.0)
 *
 * Revision history is not included (optional in the ticket). Secrets are never written; see
 * BACKUP_EXCLUDED and docs/project-backup.md.
 */

export const BACKUP_FORMAT = 'lexisync-project-backup';
/** Bump when the layout changes in a way an older restore cannot read. */
export const BACKUP_SCHEMA_VERSION = 1;

/** Server-side caps, for export and restore alike. */
export const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
export const MAX_BACKUP_FILES = 5000;
export const MAX_BACKUP_KEYS = 100_000;

export const BACKUP_FILES = {
  manifest: 'manifest.json',
  project: 'project.json',
  keys: 'keys.json',
  glossary: 'glossary.csv',
  tm: 'translation-memory.tmx',
  screenshotDir: 'screenshots/',
  variants: 'variants.json',
} as const;

/** What a backup never contains. Shown in the manifest and in docs/project-backup.md. */
export const BACKUP_EXCLUDED = [
  'api_keys',
  'mt_provider_keys',
  'webhooks',
  'notification_targets',
  'members_and_invitations',
  'two_factor_and_sessions',
  'org_translation_memory',
  'revision_history',
  'comments',
  'tasks',
  'audit_log',
  'publish_history',
  // Source Releases are release/publish history (key manifests and frozen pins), rebuilt by CI/CD.
  'source_releases',
  // Variant override revisions are revision history, like translation revisions.
  'variant_override_revisions',
  'import_batches',
  'translate_jobs',
  'quality_issues',
] as const;

export type BackupLanguage = {
  code: string;
  name: string | null;
  isSource: boolean;
  reviewRequired: boolean | null;
};

export type BackupProject = {
  name: string;
  description: string | null;
  referenceLng: string;
  sourceLanguage: string;
  qualityConfig: unknown;
  autoTranslateConfig: unknown;
  styleGuide: unknown;
  reviewQueueThreshold: number | null;
  languages: BackupLanguage[];
  namespaces: string[];
};

export type BackupTranslation = {
  language: string;
  value: string;
  contentStatus: string;
  reviewStatus: string;
  reviewReason: string | null;
  origin: string;
  stale: boolean;
};

export type BackupKey = {
  namespace: string;
  key: string;
  description: string | null;
  maxLength: number | null;
  tags: string[];
  translations: BackupTranslation[];
  screenshots: { id: string; rect: unknown }[];
};

export type BackupScreenshot = {
  id: string;
  file: string;
  contentType: string;
  width: number;
  height: number;
};

export type BackupManifest = {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  project: { name: string };
  counts: {
    languages: number;
    namespaces: number;
    keys: number;
    translations: number;
    glossaryTerms: number;
    tmEntries: number;
    screenshots: number;
  };
  screenshots: BackupScreenshot[];
  excluded: readonly string[];
  /** Screenshots whose image was missing in storage when the backup was made. */
  missingScreenshots?: number;
};

export type ManifestCheck =
  | { ok: true; manifest: BackupManifest }
  | { ok: false; code: 'not_a_backup' | 'newer_schema' | 'invalid_manifest'; error: string };

/**
 * Is this a backup this version can restore? A newer schemaVersion is refused with a clear
 * message instead of a partial restore.
 */
export function checkBackupManifest(raw: unknown): ManifestCheck {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'not_a_backup', error: 'This zip is not a LexiSync project backup.' };
  }
  const m = raw as Record<string, unknown>;
  if (m.format !== BACKUP_FORMAT) {
    return { ok: false, code: 'not_a_backup', error: 'This zip is not a LexiSync project backup.' };
  }
  const version = m.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return {
      ok: false,
      code: 'invalid_manifest',
      error: 'The backup has no valid schema version.',
    };
  }
  if (version > BACKUP_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'newer_schema',
      error: `This backup uses schema version ${version}, made by a newer LexiSync. This version reads up to schema version ${BACKUP_SCHEMA_VERSION}. Upgrade LexiSync and try again.`,
    };
  }
  if (!Array.isArray(m.screenshots)) {
    return { ok: false, code: 'invalid_manifest', error: 'The backup manifest is not valid.' };
  }
  return { ok: true, manifest: m as unknown as BackupManifest };
}

const SCREENSHOT_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Archive path of a screenshot image; only a fixed, safe shape. */
export function screenshotFile(index: number, contentType: string): string {
  return `${BACKUP_FILES.screenshotDir}${String(index + 1).padStart(5, '0')}.${SCREENSHOT_EXT[contentType] ?? 'bin'}`;
}

/** File name for the download: lexisync-backup-<slug>-<yyyy-mm-dd>.zip */
export function backupFilename(projectName: string, at: Date): string {
  const slug =
    projectName
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 40) || 'project';
  return `lexisync-backup-${slug}-${at.toISOString().slice(0, 10)}.zip`;
}
