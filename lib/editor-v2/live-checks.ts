/**
 * Editor v2 live checks (ED-4): the deterministic quality checks from
 * lib/quality-checks.ts plus cheap typing-time checks, with Dutch messages.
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

export type LiveFinding = { code: LiveCode; severity: 'error' | 'warning'; message: string };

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
      const parts = [
        meta.missing.length ? `ontbreekt: ${meta.missing.join(', ')}` : '',
        meta.extra.length ? `extra: ${meta.extra.join(', ')}` : '',
      ].filter(Boolean);
      out.push({
        code: f.code,
        severity,
        message: `Plaatshouders wijken af van de bron (${parts.join('; ')})`,
      });
    } else if (f.code === 'invalid_message_syntax') {
      out.push({ code: f.code, severity, message: 'Accolades of haken zijn niet in balans' });
    } else if (f.code === 'missing_plural_form') {
      out.push({
        code: f.code,
        severity,
        message: 'Meervoudsvorm ontbreekt ten opzichte van de bron',
      });
    } else {
      out.push({ code: 'markup_mismatch', severity, message: 'HTML-tags wijken af van de bron' });
    }
  }
  if (/^\s/.test(value) && !(source && /^\s/.test(source))) {
    out.push({ code: 'leading_whitespace', severity: 'warning', message: 'Begint met een spatie' });
  }
  if (/\s$/.test(value) && !(source && /\s$/.test(source))) {
    out.push({
      code: 'trailing_whitespace',
      severity: 'warning',
      message: 'Eindigt met een spatie',
    });
  }
  if (/\S {2,}\S/.test(value) && !/\S {2,}\S/.test(source)) {
    out.push({ code: 'double_space', severity: 'warning', message: 'Dubbele spatie' });
  }
  if (!isSource && source.trim()) {
    const a = lineBreaks(source);
    const b = lineBreaks(value);
    if (a !== b) {
      out.push({
        code: 'line_breaks',
        severity: 'warning',
        message: `Aantal regelafbrekingen wijkt af (bron ${a}, vertaling ${b})`,
      });
    }
    const sp = endPunct(source);
    const tp = endPunct(value);
    if (sp !== tp) {
      out.push({
        code: 'end_punctuation',
        severity: 'warning',
        message: sp
          ? `Eindigt niet met "${sp}" zoals de bron`
          : `Eindigt met "${tp}", de bron niet`,
      });
    }
  }
  if (opts.lang) {
    const miss = icuMissingCategories(value, opts.lang);
    if (miss.length) {
      out.push({
        code: 'icu_plural_categories',
        severity: 'warning',
        message: `ICU-meervoud mist categorie${miss.length === 1 ? '' : 'ën'} voor ${opts.lang}: ${miss.join(', ')}`,
      });
    }
  }
  if (opts.maxLength && opts.maxLength > 0) {
    const n = graphemeLength(value);
    if (n > opts.maxLength) {
      out.push({
        code: 'over_length',
        severity: 'warning',
        message: `${n - opts.maxLength} ${n - opts.maxLength === 1 ? 'teken' : 'tekens'} te lang (max ${opts.maxLength})`,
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
