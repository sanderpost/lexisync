/**
 * Editor v2 status workflow (ED-6): one definition of the per-(key, language)
 * status and flags, used by the grid (client), the /api/catalog filters and
 * the sidebar counts (server). Pure: Prisma where builders, no queries.
 *
 * Status, first match wins:
 *   untranslated  no row or an empty value
 *   draft         contentStatus = draft
 *   needs_review  target that is stale, or not approved (origin 'reference'
 *                 counts as approved, matching qualityStatusSummaryFast)
 *   reviewed      everything else (source rows with a value are reviewed)
 */
import type { Prisma } from '@/generated/prisma/client';

export const EDITOR_STATUSES = ['untranslated', 'draft', 'needs_review', 'reviewed'] as const;
export type EditorStatus = (typeof EDITOR_STATUSES)[number];

/**
 * UX-02: statuses a filter (URL, sidebar, /api/catalog) can select. `incomplete`
 * matches every row that is not reviewed: needs_review | draft | untranslated.
 */
export const EDITOR_FILTER_STATUSES = [...EDITOR_STATUSES, 'incomplete'] as const;
export type EditorFilterStatus = (typeof EDITOR_FILTER_STATUSES)[number];

export const EDITOR_FLAGS = [
  'stale',
  'issues',
  'over_length',
  'ai',
  'duplicate',
  'comments',
] as const;
export type EditorFlag = (typeof EDITOR_FLAGS)[number];

export type StatusRow = {
  value?: string | null;
  stale?: boolean;
  reviewStatus?: string;
  origin?: string;
  contentStatus?: string;
};

export function classifyRow(row: StatusRow | undefined, isSource: boolean): EditorStatus {
  if (!row || !row.value || !row.value.trim()) return 'untranslated';
  if (row.contentStatus === 'draft') return 'draft';
  if (isSource) return 'reviewed';
  if (row.stale) return 'needs_review';
  return row.reviewStatus === 'approved' || row.origin === 'reference'
    ? 'reviewed'
    : 'needs_review';
}

export function parseEditorStatus(raw: string | null | undefined): EditorFilterStatus | null {
  if (raw === 'missing') return 'untranslated';
  return (EDITOR_FILTER_STATUSES as readonly string[]).includes(raw ?? '')
    ? (raw as EditorFilterStatus)
    : null;
}

export function parseFlags(raw: string | null | undefined): EditorFlag[] {
  const set = new Set((raw ?? '').split(',').map((s) => s.trim()));
  return EDITOR_FLAGS.filter((f) => set.has(f));
}

/** Over max length, counted in code points (what SQL and the server can count). */
export function isOverLength(
  value: string | null | undefined,
  maxLength: number | null | undefined,
) {
  return !!maxLength && maxLength > 0 && Array.from(value ?? '').length > maxLength;
}

const NOTHING: Prisma.KeyWhereInput = { id: { in: [] } };

/** Keys whose row for `lang` has this status (`incomplete` = not reviewed). */
export function statusKeyWhere(
  status: EditorFilterStatus,
  lang: string,
  referenceLng: string,
): Prisma.KeyWhereInput {
  const isSource = lang === referenceLng;
  if (status === 'incomplete') {
    return {
      OR: (['needs_review', 'draft', 'untranslated'] as const).map((s) =>
        statusKeyWhere(s, lang, referenceLng),
      ),
    };
  }
  const filled = { languageCode: lang, value: { not: '' } };
  if (status === 'untranslated') {
    return {
      OR: [
        { translations: { none: { languageCode: lang } } },
        { translations: { some: { languageCode: lang, value: '' } } },
      ],
    };
  }
  if (status === 'draft') {
    return { translations: { some: { ...filled, contentStatus: 'draft' } } };
  }
  if (status === 'needs_review') {
    if (isSource) return NOTHING;
    return {
      translations: {
        some: {
          ...filled,
          contentStatus: { not: 'draft' },
          OR: [
            { stale: true },
            { AND: [{ reviewStatus: { not: 'approved' } }, { origin: { not: 'reference' } }] },
          ],
        },
      },
    };
  }
  if (isSource) {
    return { translations: { some: { ...filled, contentStatus: { not: 'draft' } } } };
  }
  return {
    translations: {
      some: {
        ...filled,
        contentStatus: { not: 'draft' },
        stale: false,
        OR: [{ reviewStatus: 'approved' }, { origin: 'reference' }],
      },
    },
  };
}

/**
 * Keys with a flag for `lang`. over_length and duplicate (ED-12, same
 * normalized source; language-independent) need ids computed by the caller.
 */
export function flagKeyWhere(
  flag: EditorFlag,
  lang: string,
  overLengthIds: string[] = [],
  duplicateIds: string[] = [],
): Prisma.KeyWhereInput {
  if (flag === 'duplicate') return { id: { in: duplicateIds } };
  // ED-17: open comments about the key as a whole or about this language.
  if (flag === 'comments') {
    return {
      comments: {
        some: { resolvedAt: null, OR: [{ languageCode: null }, { languageCode: lang }] },
      },
    };
  }
  if (flag === 'stale') return { translations: { some: { languageCode: lang, stale: true } } };
  if (flag === 'ai') return { translations: { some: { languageCode: lang, origin: 'ai' } } };
  if (flag === 'issues') {
    return {
      qualityIssues: {
        some: { languageCode: lang, status: 'open', code: { not: 'stale_target' } },
      },
    };
  }
  return { id: { in: overLengthIds } };
}
