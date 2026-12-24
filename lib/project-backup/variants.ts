/**
 * REL-01: Content Variants (VAR-01..VAR-07) in the project backup.
 *
 * variants.json holds the authored variant data of a project:
 * - variants: slug, name, parent (the parent variant's slug, null for root variants),
 *   terminologyInstruction, archivedAt
 * - glossaryTerms: the variant glossary (same columns as the project glossary)
 * - overrides: sparse overrides by namespace + key + language, with value, contentStatus,
 *   reviewStatus, origin and stale
 *
 * Database ids never leave the server (parents are named by slug, keys by namespace + identifier),
 * so ids are always new after a restore and parentId is remapped through the slug.
 * The override revision history is not included, like the translation revision history.
 * Backups made before this file existed (for example 1.1.0) restore with no variants.
 */

export type BackupVariantGlossaryTerm = {
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: string;
  caseSensitive: boolean;
  notes: string | null;
  enabled: boolean;
};

export type BackupVariantOverride = {
  namespace: string;
  key: string;
  language: string;
  value: string;
  contentStatus: string;
  reviewStatus: string;
  origin: string;
  stale: boolean;
};

export type BackupVariant = {
  slug: string;
  name: string;
  parent: string | null;
  terminologyInstruction: string | null;
  archivedAt: string | null;
  glossaryTerms: BackupVariantGlossaryTerm[];
  overrides: BackupVariantOverride[];
};

export const VARIANTS_FILE = 'variants.json';
export const MAX_BACKUP_VARIANTS = 1_000;

const LANG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,34}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const KINDS = new Set(['required', 'preferred', 'forbidden']);
const CONTENT = new Set(['active', 'draft']);
const REVIEW = new Set(['unreviewed', 'approved', 'rejected']);
const ORIGINS = new Set(['human', 'ai', 'import']);

export class BackupVariantsInvalid extends Error {}

function bad(what: string): never {
  throw new BackupVariantsInvalid(`The backup has an invalid ${what}.`);
}

function str(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) bad(what);
  return value;
}

function optStr(value: unknown, what: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > max) bad(what);
  return value;
}

function slug(value: unknown): string {
  if (typeof value !== 'string' || !SLUG.test(value)) bad('content variant slug');
  return value;
}

function lang(value: unknown): string {
  if (typeof value !== 'string' || !LANG.test(value)) bad('language code in content variants');
  return value;
}

function obj(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad(what);
  return value as Record<string, unknown>;
}

function arr(value: unknown, what: string): unknown[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) bad(what);
  return value;
}

function date(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) bad('content variant date');
  return new Date(value).toISOString();
}

const glossaryKey = (t: { sourceTerm: string; languageCode: string | null }) =>
  `${t.sourceTerm}\0${t.languageCode ?? ''}`;

/** variants.json -> checked variants. Parents must be root variants in the same file. */
export function readBackupVariants(raw: unknown): BackupVariant[] {
  const list = Array.isArray(raw) ? raw : obj(raw, 'variants.json').variants;
  if (!Array.isArray(list)) bad('variants.json');
  if (list.length > MAX_BACKUP_VARIANTS) {
    throw new BackupVariantsInvalid(
      `The backup has more than ${MAX_BACKUP_VARIANTS} content variants.`,
    );
  }
  const seen = new Set<string>();
  const variants: BackupVariant[] = list.map((item) => {
    const v = obj(item, 'content variant');
    const s = slug(v.slug);
    if (seen.has(s)) {
      throw new BackupVariantsInvalid(`The backup lists content variant ${s} twice.`);
    }
    seen.add(s);
    const parent = v.parent === null || v.parent === undefined ? null : slug(v.parent);
    if (parent === s) {
      throw new BackupVariantsInvalid(`Content variant ${s} is its own parent.`);
    }
    const terms = new Set<string>();
    const glossaryTerms: BackupVariantGlossaryTerm[] = arr(
      v.glossaryTerms,
      'content variant glossary',
    ).map((t0) => {
      const t = obj(t0, 'content variant glossary term');
      const term: BackupVariantGlossaryTerm = {
        sourceTerm: str(t.sourceTerm, 'glossary source term', 1000),
        languageCode:
          t.languageCode === null || t.languageCode === undefined ? null : lang(t.languageCode),
        targetTerm: optStr(t.targetTerm, 'glossary target term', 1000),
        kind: KINDS.has(String(t.kind)) ? String(t.kind) : 'preferred',
        caseSensitive: t.caseSensitive === true,
        notes: optStr(t.notes, 'glossary note', 10_000),
        enabled: t.enabled !== false,
      };
      const id = glossaryKey(term);
      if (terms.has(id)) {
        throw new BackupVariantsInvalid(
          `Content variant ${s} lists glossary term ${term.sourceTerm} twice.`,
        );
      }
      terms.add(id);
      return term;
    });
    const cells = new Set<string>();
    const variantOverrides: BackupVariantOverride[] = arr(
      v.overrides,
      'content variant overrides',
    ).map((o0) => {
      const o = obj(o0, 'content variant override');
      if (typeof o.value !== 'string') bad('content variant override value');
      const override: BackupVariantOverride = {
        namespace: str(o.namespace, 'namespace', 200),
        key: str(o.key, 'key', 1000),
        language: lang(o.language),
        value: o.value,
        contentStatus: CONTENT.has(String(o.contentStatus)) ? String(o.contentStatus) : 'draft',
        reviewStatus: REVIEW.has(String(o.reviewStatus)) ? String(o.reviewStatus) : 'unreviewed',
        origin: ORIGINS.has(String(o.origin)) ? String(o.origin) : 'human',
        stale: o.stale === true,
      };
      const id = `${override.namespace}\0${override.key}\0${override.language}`;
      if (cells.has(id)) {
        throw new BackupVariantsInvalid(
          `Content variant ${s} has override ${override.namespace}:${override.key} (${override.language}) twice.`,
        );
      }
      cells.add(id);
      return override;
    });
    return {
      slug: s,
      name: str(v.name, 'content variant name', 200),
      parent,
      terminologyInstruction: optStr(
        v.terminologyInstruction,
        'content variant terminology instruction',
        10_000,
      ),
      archivedAt: date(v.archivedAt),
      glossaryTerms,
      overrides: variantOverrides,
    };
  });
  const bySlug = new Map(variants.map((v) => [v.slug, v]));
  for (const v of variants) {
    if (v.parent === null) continue;
    const parent = bySlug.get(v.parent);
    if (!parent) {
      throw new BackupVariantsInvalid(
        `Content variant ${v.slug} names parent ${v.parent}, which is not in the backup.`,
      );
    }
    if (parent.parent !== null) {
      throw new BackupVariantsInvalid(
        `Content variant ${v.slug} has a parent that is not a root content variant.`,
      );
    }
  }
  return variants;
}

/** Root variants first, then children, so every parentId exists before its children are written. */
export function variantsInRestoreOrder(variants: readonly BackupVariant[]): BackupVariant[] {
  return [
    ...variants.filter((v) => v.parent === null),
    ...variants.filter((v) => v.parent !== null),
  ];
}
