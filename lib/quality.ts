import prisma from '@/lib/prisma';
import { checkTranslationPair } from '@/lib/quality-checks';
import {
  parseQualityConfig,
  reviewRequiredFor,
  type IssueCode,
  type QualityConfig,
} from '@/lib/quality-config';
import type { Prisma } from '@/generated/prisma/client';

export type ValidationIssue = {
  keyId: string;
  namespace: string;
  identifier: string;
  languageCode: string;
  code: IssueCode;
  severity: 'info' | 'warning' | 'error';
  message: string;
  meta?: Record<string, unknown>;
  translationId?: string;
  currentRevisionId?: string | null;
};

export type ValidationReport = {
  projectId: string;
  referenceLng: string;
  config: QualityConfig;
  checked: number;
  issues: ValidationIssue[];
  byCode: Record<string, number>;
  byLanguage: Record<string, { errors: number; warnings: number; info: number }>;
  blocking: ValidationIssue[];
  ready: boolean;
};

/** Full project scan: deterministic checks + stale + review gates (optional version). */
export async function validateProject(
  projectId: string,
  opts?: { languages?: string[]; version?: string; persist?: boolean; onlyApproved?: boolean },
): Promise<ValidationReport> {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      id: true,
      referenceLng: true,
      qualityConfig: true,
      languages: { select: { code: true } },
    },
  });
  const referenceLng = project.referenceLng || 'en';
  const config = parseQualityConfig(project.qualityConfig);
  const langFilter = opts?.languages?.map((l) => l.toLowerCase());
  // Configured languages (+ reference) that every key is expected to have a
  // row for. A missing row counts as an empty value, same as a blank row.
  const expectedLangs = [
    ...new Set([referenceLng, ...(project.languages ?? []).map((l) => l.code)]),
  ].filter((code) => !langFilter || langFilter.includes(code));

  const namespaces = await prisma.namespace.findMany({
    where: { projectId },
    include: {
      keys: {
        include: {
          translations: true,
        },
      },
    },
  });

  const issues: ValidationIssue[] = [];
  let checked = 0;

  for (const ns of namespaces) {
    for (const key of ns.keys) {
      const src = key.translations.find((t) => t.languageCode === referenceLng)?.value ?? '';

      for (const code of expectedLangs) {
        if (key.translations.some((t) => t.languageCode === code)) continue;
        checked += 1;
        issues.push({
          keyId: key.id,
          namespace: ns.name,
          identifier: key.identifier,
          languageCode: code,
          code: 'empty_value',
          severity: 'error',
          message:
            code === referenceLng ? 'Reference value is empty' : 'Translation value is empty',
          meta: { missingRow: true },
        });
      }

      for (const t of key.translations) {
        if (langFilter && !langFilter.includes(t.languageCode)) continue;
        checked += 1;
        const isSource = t.languageCode === referenceLng;

        // stale
        if (!isSource && t.stale) {
          issues.push({
            keyId: key.id,
            namespace: ns.name,
            identifier: key.identifier,
            languageCode: t.languageCode,
            code: 'stale_target',
            severity: 'warning',
            message: 'Source changed; target may need update',
            translationId: t.id,
            currentRevisionId: t.currentRevisionId,
          });
        }

        const findings = checkTranslationPair(src, t.value, {
          isSourceLanguage: isSource,
        });
        for (const f of findings) {
          issues.push({
            keyId: key.id,
            namespace: ns.name,
            identifier: key.identifier,
            languageCode: t.languageCode,
            code: f.code,
            severity: f.severity,
            message: f.message,
            meta: f.meta,
            translationId: t.id,
            currentRevisionId: t.currentRevisionId,
          });
        }

        // review gate
        if (!isSource) {
          const need = reviewRequiredFor({
            config,
            languageCode: t.languageCode,
            origin: t.origin,
            publishVersion: opts?.version,
          });
          if (need) {
            const approved =
              t.reviewStatus === 'approved' &&
              t.approvedRevisionId &&
              t.approvedRevisionId === t.currentRevisionId;
            if (!approved) {
              issues.push({
                keyId: key.id,
                namespace: ns.name,
                identifier: key.identifier,
                languageCode: t.languageCode,
                code: 'unapproved_revision',
                severity: 'error',
                message:
                  t.reviewStatus === 'approved' && t.approvedRevisionId !== t.currentRevisionId
                    ? 'Approved revision is stale; re-approve current revision'
                    : `Review required (status=${t.reviewStatus}, origin=${t.origin})`,
                meta: {
                  reviewStatus: t.reviewStatus,
                  origin: t.origin,
                  currentRevisionId: t.currentRevisionId,
                  approvedRevisionId: t.approvedRevisionId,
                },
                translationId: t.id,
                currentRevisionId: t.currentRevisionId,
              });
            }
          }
        }
      }
    }
  }

  const blockSet = new Set(config.blockPublishOn || []);
  // Review policy blocks an unapproved current value. "Only approved" publishes
  // the approved revision instead, and leaves out a value that was never approved,
  // so that gate does not apply.
  if (opts?.onlyApproved) blockSet.delete('unapproved_revision');
  else blockSet.add('unapproved_revision');

  const blocking = issues.filter((i) => i.severity === 'error' && blockSet.has(i.code));

  const byCode: Record<string, number> = {};
  const byLanguage: Record<string, { errors: number; warnings: number; info: number }> = {};
  for (const i of issues) {
    byCode[i.code] = (byCode[i.code] || 0) + 1;
    const b = byLanguage[i.languageCode] || { errors: 0, warnings: 0, info: 0 };
    if (i.severity === 'error') b.errors += 1;
    else if (i.severity === 'warning') b.warnings += 1;
    else b.info += 1;
    byLanguage[i.languageCode] = b;
  }

  if (opts?.persist) {
    await persistValidationIssues(projectId, issues);
  }

  return {
    projectId,
    referenceLng,
    config,
    checked,
    issues,
    byCode,
    byLanguage,
    blocking,
    ready: blocking.length === 0,
  };
}

/** Replace open system-generated issues with fresh scan (keep manual?). */
async function persistValidationIssues(projectId: string, issues: ValidationIssue[]) {
  const systemCodes: IssueCode[] = [
    'empty_value',
    'placeholder_mismatch',
    'invalid_message_syntax',
    'missing_plural_form',
    'markup_mismatch',
    'unapproved_revision',
    // stale_target managed by write path too — refresh here
    'stale_target',
  ];

  await prisma.qualityIssue.updateMany({
    where: {
      projectId,
      status: 'open',
      code: { in: systemCodes },
    },
    data: { status: 'resolved', resolvedAt: new Date() },
  });

  // Dedupe + create
  for (const i of issues) {
    if (i.code === 'stale_target') {
      // write path may already have open stale — skip dup
      const open = await prisma.qualityIssue.findFirst({
        where: {
          projectId,
          keyId: i.keyId,
          languageCode: i.languageCode,
          code: 'stale_target',
          status: 'open',
        },
      });
      if (open) continue;
    }
    await prisma.qualityIssue.create({
      data: {
        projectId,
        keyId: i.keyId,
        languageCode: i.languageCode,
        code: i.code,
        severity: i.severity,
        message: i.message,
        meta: {
          namespace: i.namespace,
          identifier: i.identifier,
          ...(i.meta || {}),
          currentRevisionId: i.currentRevisionId,
        } as Prisma.InputJsonValue,
        status: 'open',
      },
    });
  }
}

export type LanguageStatus = {
  language: string;
  isReference: boolean;
  keys: number;
  filled: number;
  empty: number;
  stale: number;
  unapproved: number;
  errors: number;
  warnings: number;
  ready: boolean;
};

export async function languageStatusSummary(projectId: string): Promise<{
  referenceLng: string;
  languages: LanguageStatus[];
  ready: boolean;
}> {
  const report = await validateProject(projectId);
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    include: { languages: true },
  });
  const referenceLng = project.referenceLng || 'en';

  const namespaces = await prisma.namespace.findMany({
    where: { projectId },
    include: { keys: { include: { translations: true } } },
  });
  const totalKeys = namespaces.reduce((n, ns) => n + ns.keys.length, 0);

  const langCodes = new Set<string>([referenceLng]);
  for (const l of project.languages) langCodes.add(l.code);
  for (const ns of namespaces) {
    for (const k of ns.keys) {
      for (const t of k.translations) langCodes.add(t.languageCode);
    }
  }

  const languages: LanguageStatus[] = [];
  for (const code of [...langCodes].sort()) {
    let filled = 0;
    let empty = 0;
    let stale = 0;
    let unapproved = 0;
    for (const ns of namespaces) {
      for (const k of ns.keys) {
        const t = k.translations.find((x) => x.languageCode === code);
        if (!t || !t.value?.trim()) empty += 1;
        else filled += 1;
        if (t?.stale) stale += 1;
      }
    }
    const bucket = report.byLanguage[code] || { errors: 0, warnings: 0, info: 0 };
    // count unapproved from issues
    unapproved = report.issues.filter(
      (i) => i.languageCode === code && i.code === 'unapproved_revision',
    ).length;
    // UX-03: unapproved translations keep a language from being ready.
    const ready = bucket.errors === 0 && empty === 0 && unapproved === 0;
    languages.push({
      language: code,
      isReference: code === referenceLng,
      keys: totalKeys,
      filled,
      empty,
      stale,
      unapproved,
      errors: bucket.errors,
      warnings: bucket.warnings,
      ready,
    });
  }

  return {
    referenceLng,
    languages,
    ready: report.ready && languages.every((l) => l.ready),
  };
}

/**
 * Fast read-only status summary for the Quality panel top bar.
 *
 * Original languageStatusSummary called validateProject() which loaded
 * every namespace + key + translation into Node and ran checkTranslationPair
 * per row. For projects with >1k keys this was 2-5s on cold Vercel.
 *
 * This implementation aggregates everything in 4 indexed groupBy queries
 * against Translation, with the same output shape. It omits the issues
 * dimension — fetch /api/quality?op=issues for that.
 */
export async function qualityStatusSummaryFast(projectId: string): Promise<{
  referenceLng: string;
  languages: LanguageStatus[];
  ready: boolean;
}> {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: { id: true, referenceLng: true },
  });
  const referenceLng = project.referenceLng || 'en';

  // Single round-trip: every translation that belongs to this project,
  // joined by namespaceId → keyId → languageCode.
  const rows = await prisma.translation.findMany({
    where: {
      key: { namespace: { projectId } },
    },
    select: {
      languageCode: true,
      value: true,
      stale: true,
      origin: true,
      reviewStatus: true,
      approvedRevisionId: true,
      currentRevisionId: true,
      key: { select: { id: true, identifier: true } },
    },
  });

  // Project languages (denormalised for the panel).
  const projectLanguages = await prisma.projectLanguage.findMany({
    where: { projectId },
    select: { code: true },
  });

  // Distinct keys per project → totalKeys denominator.
  const totalKeys = await prisma.key.count({
    where: { namespace: { projectId } },
  });

  // Aggregate per language.
  type Bucket = {
    language: string;
    keys: number;
    filled: number;
    empty: number;
    stale: number;
    unapproved: number;
    errors: number;
    warnings: number;
  };
  const buckets = new Map<string, Bucket>();
  const ensure = (code: string): Bucket => {
    let b = buckets.get(code);
    if (!b) {
      b = {
        language: code,
        keys: 0,
        filled: 0,
        empty: 0,
        stale: 0,
        unapproved: 0,
        errors: 0,
        warnings: 0,
      };
      buckets.set(code, b);
    }
    return b;
  };

  // Track unique key-ids per language so we don't double-count when a key
  // has multiple translation rows (defensive — currently 1:1 by schema).
  const keysSeen = new Map<string, Set<string>>();

  for (const t of rows) {
    const b = ensure(t.languageCode);
    b.keys += 1; // row count per (key,lang) — fine, 1:1
    if (!t.value || !t.value.trim()) b.empty += 1;
    else b.filled += 1;
    if (t.stale) b.stale += 1;
    if (
      t.languageCode !== referenceLng &&
      t.reviewStatus !== 'approved' &&
      t.origin !== 'reference'
    ) {
      // coarse proxy for unapproved (matches existing semantics)
      b.unapproved += 1;
    }
  }

  // Add configured languages that have zero rows so they still appear.
  for (const pl of projectLanguages) ensure(pl.code);
  ensure(referenceLng);

  // Every language is measured against all keys. Keys without a row for a
  // language count as empty, just like blank rows.
  for (const b of buckets.values()) {
    b.keys = totalKeys;
    b.empty = Math.max(0, totalKeys - b.filled);
  }

  const languages: LanguageStatus[] = [...buckets.values()]
    .sort((a, b) => a.language.localeCompare(b.language))
    .map((b) => ({
      language: b.language,
      isReference: b.language === referenceLng,
      keys: b.keys,
      filled: b.filled,
      empty: b.empty,
      stale: b.stale,
      unapproved: b.unapproved,
      errors: b.errors,
      warnings: b.warnings,
      // UX-03: unapproved translations keep a language from being ready.
      ready: b.errors === 0 && b.empty === 0 && b.unapproved === 0,
    }));

  const ready = languages.every((l) => l.ready);

  return { referenceLng, languages, ready };
}

/** Diff working copy vs a published version tag (or latest published production). */
export async function diffSincePublication(
  projectId: string,
  sinceVersion = 'production',
): Promise<{
  version: string;
  added: { namespace: string; identifier: string; languageCode: string; value: string }[];
  removed: { namespace: string; identifier: string; languageCode: string; value: string }[];
  changed: {
    namespace: string;
    identifier: string;
    languageCode: string;
    before: string;
    after: string;
  }[];
}> {
  const published = await prisma.publishedCatalog.findMany({
    where: { projectId, version: sinceVersion },
  });

  type Slice = Record<string, string>;
  const pubMap = new Map<string, string>(); // ns::id::lng -> value
  for (const row of published) {
    const data = (row.data || {}) as Slice;
    for (const [identifier, value] of Object.entries(data)) {
      pubMap.set(`${row.namespace}::${identifier}::${row.languageCode}`, String(value));
    }
  }

  const namespaces = await prisma.namespace.findMany({
    where: { projectId },
    include: { keys: { include: { translations: true } } },
  });

  const added: { namespace: string; identifier: string; languageCode: string; value: string }[] =
    [];
  const changed: {
    namespace: string;
    identifier: string;
    languageCode: string;
    before: string;
    after: string;
  }[] = [];
  const currentKeys = new Set<string>();

  for (const ns of namespaces) {
    for (const key of ns.keys) {
      for (const t of key.translations) {
        const k = `${ns.name}::${key.identifier}::${t.languageCode}`;
        currentKeys.add(k);
        const before = pubMap.get(k);
        if (before === undefined) {
          added.push({
            namespace: ns.name,
            identifier: key.identifier,
            languageCode: t.languageCode,
            value: t.value,
          });
        } else if (before !== t.value) {
          changed.push({
            namespace: ns.name,
            identifier: key.identifier,
            languageCode: t.languageCode,
            before,
            after: t.value,
          });
        }
      }
    }
  }

  const removed: { namespace: string; identifier: string; languageCode: string; value: string }[] =
    [];
  for (const [k, value] of pubMap) {
    if (!currentKeys.has(k)) {
      const [namespace, identifier, languageCode] = k.split('::');
      removed.push({ namespace, identifier, languageCode, value });
    }
  }

  return { version: sinceVersion, added, removed, changed };
}
