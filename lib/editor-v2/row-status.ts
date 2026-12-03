/**
 * Status and flags of one language row (ED-2 chrome and status strip).
 * ED-6 builds its filters on the same derivation.
 */
import { checkTranslationPair, placeholders } from '@/lib/quality-checks';

export type RowStatus = 'untranslated' | 'draft' | 'needs_review' | 'reviewed';

export type RowMeta = {
  stale?: boolean;
  reviewStatus?: string;
  contentStatus?: string;
};

export function rowStatus(
  value: string | undefined,
  meta: RowMeta | undefined,
  isSource: boolean,
): RowStatus {
  if (!value || !value.trim()) return 'untranslated';
  if (meta?.contentStatus === 'draft') return 'draft';
  if (isSource || meta?.reviewStatus === 'approved') return 'reviewed';
  return 'needs_review';
}

/** User-perceived characters (grapheme clusters), so emoji and accents count once. */
export function graphemeLength(s: string): number {
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (!Seg) return Array.from(s).length;
  let n = 0;
  for (const _ of new Seg(undefined, { granularity: 'grapheme' }).segment(s)) n++;
  return n;
}

export type LengthState = 'none' | 'ok' | 'warn' | 'over';

/** Neutral under 90% of maxLength, warning from 90%, danger above the limit. */
export function lengthState(length: number, maxLength: number | null | undefined): LengthState {
  if (!maxLength || maxLength <= 0) return 'none';
  if (length > maxLength) return 'over';
  return length >= maxLength * 0.9 ? 'warn' : 'ok';
}

export type RowFlags = {
  length: number;
  lengthState: LengthState;
  stale: boolean;
  /** Error-level check findings other than "empty". */
  issue: boolean;
  /** null when there is nothing to compare (source row, no source placeholders, empty value). */
  placeholdersOk: boolean | null;
};

export function rowFlags(opts: {
  value: string | undefined;
  source: string | undefined;
  meta: RowMeta | undefined;
  isSource: boolean;
  maxLength?: number | null;
}): RowFlags {
  const value = opts.value ?? '';
  const length = graphemeLength(value);
  const findings = value.trim()
    ? checkTranslationPair(opts.source, value, { isSourceLanguage: opts.isSource })
    : [];
  const issue = findings.some((f) => f.severity === 'error' && f.code !== 'empty_value');
  const comparable = !opts.isSource && !!value.trim() && placeholders(opts.source ?? '').length > 0;
  return {
    length,
    lengthState: lengthState(length, opts.maxLength),
    stale: !opts.isSource && !!opts.meta?.stale,
    issue,
    placeholdersOk: comparable ? !findings.some((f) => f.code === 'placeholder_mismatch') : null,
  };
}
