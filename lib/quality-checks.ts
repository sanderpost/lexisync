/**
 * Deterministic localization quality checks (no ML).
 * Compare source (reference) string vs target string.
 */

export type CheckFinding = {
  code:
    | 'empty_value'
    | 'placeholder_mismatch'
    | 'invalid_message_syntax'
    | 'missing_plural_form'
    | 'markup_mismatch';
  severity: 'info' | 'warning' | 'error';
  message: string;
  meta?: Record<string, unknown>;
};

/** {{name}} {name} %# %s %d $t(...) ICU-ish args */
const PLACEHOLDER_RE =
  /\{\{\s*[\w.]+\s*\}\}|\{[\w]+(?:,[^}]*)?\}|%(?:\d+\$)?[sdif]|%\w+|\$t\([^)]+\)/g;

const HTML_TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;

/** Placeholder tokens in a string, in order (shared with the Editor v2 row chrome). */
export function placeholders(s: string): string[] {
  return [...s.matchAll(PLACEHOLDER_RE)].map((m) => m[0].replace(/\s+/g, ''));
}

function tagNames(s: string): string[] {
  return [...s.matchAll(HTML_TAG_RE)].map((m) => m[1].toLowerCase()).sort();
}

function braceBalance(s: string): boolean {
  let curly = 0;
  let square = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{') curly++;
    else if (c === '}') curly--;
    else if (c === '[') square++;
    else if (c === ']') square--;
    if (curly < 0 || square < 0) return false;
  }
  return curly === 0 && square === 0;
}

/** Detect ICU plural/select skeleton in source */
function hasIcuPlural(s: string): boolean {
  return /,\s*plural\s*,/.test(s) || /,\s*select\s*,/.test(s);
}

/** Extract plural category keys: one, other, zero, few, many, =0, =1 */
function pluralCategories(s: string): string[] {
  const cats: string[] = [];
  const re = /\b(zero|one|two|few|many|other|=\d+)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) cats.push(m[1]);
  return cats;
}

/**
 * Run all deterministic checks for one target against its source.
 * Source may be empty (then only target syntax / empty checks run).
 */
export function checkTranslationPair(
  source: string | null | undefined,
  target: string | null | undefined,
  opts?: { isSourceLanguage?: boolean },
): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const src = source ?? '';
  const tgt = target ?? '';

  if (opts?.isSourceLanguage) {
    // Source-language rows: syntax only
    if (!tgt.trim()) {
      findings.push({
        code: 'empty_value',
        severity: 'error',
        message: 'Reference value is empty',
      });
    }
    if (tgt && !braceBalance(tgt)) {
      findings.push({
        code: 'invalid_message_syntax',
        severity: 'error',
        message: 'Unbalanced braces/brackets in reference value',
      });
    }
    return findings;
  }

  if (!tgt.trim()) {
    findings.push({
      code: 'empty_value',
      severity: 'error',
      message: 'Translation value is empty',
    });
    return findings; // further checks meaningless
  }

  if (!braceBalance(tgt)) {
    findings.push({
      code: 'invalid_message_syntax',
      severity: 'error',
      message: 'Unbalanced braces/brackets in translation',
    });
  }

  // Placeholders
  if (src.trim()) {
    const sp = placeholders(src).sort();
    const tp = placeholders(tgt).sort();
    const missing = sp.filter((p) => !tp.includes(p));
    const extra = tp.filter((p) => !sp.includes(p));
    if (missing.length || extra.length) {
      findings.push({
        code: 'placeholder_mismatch',
        severity: 'error',
        message: 'Placeholders differ from reference',
        meta: { missing, extra, source: sp, target: tp },
      });
    }

    // Markup tags
    const st = tagNames(src);
    const tt = tagNames(tgt);
    if (st.join(',') !== tt.join(',')) {
      findings.push({
        code: 'markup_mismatch',
        severity: 'warning',
        message: 'HTML/XML tags differ from reference',
        meta: { sourceTags: st, targetTags: tt },
      });
    }

    // ICU plural forms
    if (hasIcuPlural(src)) {
      const sc = new Set(pluralCategories(src));
      const tc = new Set(pluralCategories(tgt));
      if (sc.has('other') && !tc.has('other')) {
        findings.push({
          code: 'missing_plural_form',
          severity: 'error',
          message: 'Missing ICU plural category "other"',
          meta: { source: [...sc], target: [...tc] },
        });
      } else {
        const miss = [...sc].filter((c) => !tc.has(c));
        if (miss.length) {
          findings.push({
            code: 'missing_plural_form',
            severity: 'warning',
            message: `Missing plural categories: ${miss.join(', ')}`,
            meta: { missing: miss, source: [...sc], target: [...tc] },
          });
        }
      }
    }
  }

  return findings;
}
