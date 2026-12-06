/**
 * Editor v2 live checks (ED-4): the deterministic quality checks from
 * lib/quality-checks.ts plus cheap typing-time checks, as data (the UI words them per language).
 * Errors block approving (not saving); warnings are informational.
 */
import { checkTranslationPair, placeholders } from '@/lib/quality-checks';
import { icuMissingCategories } from './icu';
import { graphemeLength } from './row-status';

export type LiveCode =
  | 'placeholder_mismatch'
  | 'invalid_message_syntax'
  | 'missing_plural_form'
  | 'icu_plural_categories'
  | 'markup_mismatch'
  | 'leading_whitespace'
  | 'trailing_whitespace'
  | 'double_space'
  | 'line_breaks'
  | 'end_punctuation'
  | 'over_length'
  | 'glossary_required'
  | 'glossary_forbidden';

/**
 * What a finding is about, as data. The UI turns it into a sentence in the
 * current language with `findingMessage` (./i18n/format).
 */
export type FindingParams = {
  /** placeholder_mismatch */
  missing?: string[];
  extra?: string[];
  /** line_breaks: counts; glossary_*: the source term. */
  source?: number | string;
  /** line_breaks: translation count; end_punctuation: the translation's ending. */
  value?: number | string;
  /** end_punctuation: the ending of the source ('' = the source has none). */
  sourceEnd?: string;
  /** glossary_*: the target term. */
  target?: string;
  /** icu_plural_categories */
  lang?: string;
  categories?: string[];
  /** over_length */
  over?: number;
  max?: number;
};

export type LiveFinding = {
  code: LiveCode;
  severity: 'error' | 'warning';
  params?: FindingParams;
};

const END_PUNCT = /[.!?:;…。！？]$/u;

function endPunct(s: string): string {
  const m = s.trimEnd().match(END_PUNCT);
  return m ? m[0] : '';
}

function lineBreaks(s: string): number {
  return s.split('\n').length - 1;
}

export function liveChecks(opts: {
  source: string | undefined;
  value: string;
  isSource: boolean;
  maxLength?: number | null;
  /** Row language; enables the ICU plural category check (ED-15). */
  lang?: string;
}): LiveFinding[] {
  const { value, isSource } = opts;
  const source = opts.source ?? '';
  // Empty values never reach the pair checks, so 'empty_value' cannot occur below.
  if (!value.trim()) return [];
  const out: LiveFinding[] = [];
  for (const f of checkTranslationPair(source, value, { isSourceLanguage: isSource })) {
    const severity = f.severity === 'error' ? 'error' : 'warning';
    if (f.code === 'placeholder_mismatch') {
      const meta = f.meta as { missing: string[]; extra: string[] };
      out.push({
        code: f.code,
        severity,
        params: { missing: meta.missing, extra: meta.extra },
      });
    } else if (f.code === 'invalid_message_syntax') {
      out.push({ code: f.code, severity });
    } else if (f.code === 'missing_plural_form') {
      out.push({ code: f.code, severity });
    } else {
      out.push({ code: 'markup_mismatch', severity });
    }
  }
  if (/^\s/.test(value) && !(source && /^\s/.test(source))) {
    out.push({ code: 'leading_whitespace', severity: 'warning' });
  }
  if (/\s$/.test(value) && !(source && /\s$/.test(source))) {
    out.push({ code: 'trailing_whitespace', severity: 'warning' });
  }
  if (/\S {2,}\S/.test(value) && !/\S {2,}\S/.test(source)) {
    out.push({ code: 'double_space', severity: 'warning' });
  }
  if (!isSource && source.trim()) {
    const a = lineBreaks(source);
    const b = lineBreaks(value);
    if (a !== b) {
      out.push({
        code: 'line_breaks',
        severity: 'warning',
        params: { source: a, value: b },
      });
    }
    const sp = endPunct(source);
    const tp = endPunct(value);
    if (sp !== tp) {
      out.push({
        code: 'end_punctuation',
        severity: 'warning',
        params: { sourceEnd: sp, value: tp },
      });
    }
  }
  if (opts.lang) {
    const miss = icuMissingCategories(value, opts.lang);
    if (miss.length) {
      out.push({
        code: 'icu_plural_categories',
        severity: 'warning',
        params: { lang: opts.lang, categories: miss },
      });
    }
  }
  if (opts.maxLength && opts.maxLength > 0) {
    const n = graphemeLength(value);
    if (n > opts.maxLength) {
      out.push({
        code: 'over_length',
        severity: 'warning',
        params: { over: n - opts.maxLength, max: opts.maxLength },
      });
    }
  }
  return out;
}

/** Approving is blocked while any error-level finding remains. */
export function canApprove(findings: LiveFinding[]): boolean {
  return !findings.some((f) => f.severity === 'error');
}

export type Token = { from: number; to: number; text: string };

const TOKEN_SRC =
  /\{\{\s*[\w.]+\s*\}\}|\{[\w]+(?:,[^}]*)?\}|%(?:\d+\$)?[sdif]|%\w+|\$t\([^)]+\)|<\/?[a-zA-Z][a-zA-Z0-9]*\b[^>]*>/
    .source;

/** A fresh global matcher for placeholders and HTML tags (CodeMirror chips). */
export function tokenRegExp(): RegExp {
  return new RegExp(TOKEN_SRC, 'g');
}

/** Placeholder and HTML-tag spans, rendered as atomic chips. */
export function tokenSpans(s: string): Token[] {
  return [...s.matchAll(tokenRegExp())].map((m) => ({
    from: m.index!,
    to: m.index! + m[0].length,
    text: m[0],
  }));
}

/** Split text into plain and token parts (for read-only chip rendering). */
export function splitTokens(s: string): { text: string; token: boolean }[] {
  const out: { text: string; token: boolean }[] = [];
  let at = 0;
  for (const t of tokenSpans(s)) {
    if (t.from > at) out.push({ text: s.slice(at, t.from), token: false });
    out.push({ text: t.text, token: true });
    at = t.to;
  }
  if (at < s.length) out.push({ text: s.slice(at), token: false });
  return out;
}

/** Source placeholder n (1-based) for Alt+Shift+n, without duplicates. */
export function sourcePlaceholder(source: string | undefined, n: number): string | null {
  const unique = [...new Set(placeholders(source ?? ''))];
  return unique[n - 1] ?? null;
}
