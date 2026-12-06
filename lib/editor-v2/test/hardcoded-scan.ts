/**
 * ED-28 heuristic: finds user-facing strings that are hard-coded in editor
 * source instead of coming from the `editor` i18n namespace. It is a lint, not
 * a proof: it flags what a reviewer would flag, and a small allow-list (with a
 * reason per entry) covers the rest.
 *
 * Flagged:
 *  1. JSX text that contains letters.
 *  2. User-facing JSX attributes (aria-label, title, placeholder, alt, …) whose
 *     value is a literal / template with letters.
 *  3. Literals passed to announcers/toasts/dialogs (setAnnouncement, setError,
 *     setMsg, alert, confirm, …).
 *  4. Locale literals in `toLocale*String('xx-XX')`, `Intl.*('xx')`.
 *  5. Sentence-like literals anywhere: ≥ 2 words starting with a capital, a
 *     non-ASCII letter, or a common Dutch/English function word.
 */
import ts from 'typescript';

export type Finding = { file: string; line: number; rule: string; text: string };

/** One reviewed exception: a finding in `file` whose text contains `includes`. */
export type Allow = { file: string; includes: string; reason: string };

export function applyAllow(findings: Finding[], allow: readonly Allow[]): Finding[] {
  return findings.filter(
    (f) => !allow.some((a) => a.file === f.file && f.text.includes(a.includes)),
  );
}

const USER_ATTRS = new Set([
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-placeholder',
  'aria-valuetext',
  'title',
  'placeholder',
  'alt',
  'label',
]);
const ANNOUNCERS = new Set([
  'setAnnouncement',
  'setError',
  'setMsg',
  'setNotice',
  'setStatus',
  'setMessage',
  'toast',
  'alert',
  'confirm',
  'prompt',
]);
const FUNCTION_WORDS =
  /\b(de|het|een|en|of|niet|geen|voor|met|naar|van|bij|wordt|zijn|is|dit|deze|alle|nieuwe?|the|and|or|not|no|for|with|to|from|is|are|this|these|all|new|failed|saved|error)\b/i;

const hasLetters = (s: string) => /[A-Za-z\u00C0-\u024F]{2,}/.test(s);

function sentenceLike(s: string): boolean {
  const v = s.trim();
  if (!hasLetters(v)) return false;
  if (/[\u00C0-\u024F]/.test(v)) return true; // accented letters → natural language
  const words = v.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w));
  if (words.length < 2) return false;
  if (/^[\w./:#@\-[\]()*+?^$|\\ ,=<>!&%"'`{}~;]*$/.test(v) && !/^[A-Z][a-z]/.test(v)) {
    // looks like a selector / class list / expression; only flag with function words
    return words.length >= 3 && FUNCTION_WORDS.test(v) && /^[A-Za-z][a-z']+(\s|$)/.test(v);
  }
  return /^[A-Z\u00C0-\u00DE]/.test(v) || FUNCTION_WORDS.test(v);
}

/** Literal positions that are code, not copy. */
function isCodePosition(n: ts.Node): boolean {
  const p = n.parent;
  if (!p) return false;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p))
    return true;
  if (ts.isExternalModuleReference(p) || ts.isModuleDeclaration(p)) return true;
  if (ts.isBinaryExpression(p) && /^(===|!==|==|!=)$/.test(p.operatorToken.getText())) return true;
  if (ts.isCaseClause(p) || ts.isElementAccessExpression(p)) return true;
  if (ts.isPropertyAssignment(p) && p.name === n) return true;
  if (ts.isJsxAttribute(p) || (p.parent && ts.isJsxAttribute(p.parent) && ts.isJsxExpression(p))) {
    const attr = ts.isJsxAttribute(p) ? p : (p.parent as ts.JsxAttribute);
    return !USER_ATTRS.has(attr.name.getText());
  }
  if (ts.isCallExpression(p)) {
    const callee = p.expression.getText();
    // t('key'), i18n.t('key'), console.*, new RegExp, querySelector, fetch, etc.
    if (/^(t|et|i18n\.t)$/.test(callee)) return true;
    if (
      /^(console\.|document\.|window\.|JSON\.|Object\.|localStorage\.|sessionStorage\.)/.test(
        callee,
      )
    )
      return true;
    if (
      /(querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|fetch|matchMedia|setAttribute|getAttribute|startsWith|endsWith|includes|indexOf|split|join|replace|replaceAll|test|match|padStart|padEnd|localeCompare|require|import|has|get|set|delete|add|push|focus|emit|on|off|dispatchEvent|CustomEvent|Error|RegExp|encodeURIComponent|useTranslation|cn|clsx|expect|it|describe)$/.test(
        callee,
      )
    )
      return true;
  }
  if (ts.isNewExpression(p)) return true;
  return false;
}

export function scanSource(file: string, text: string): Finding[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Finding[] = [];
  const add = (n: ts.Node, rule: string, s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    out.push({
      file,
      line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1,
      rule,
      text: t.slice(0, 80),
    });
  };
  const staticText = (n: ts.Node): string | null => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
    if (ts.isTemplateExpression(n))
      return [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ');
    return null;
  };
  const seen = new Set<ts.Node>();
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) {
      const s = n.getText();
      if (hasLetters(s)) add(n, 'jsx-text', s);
    } else if (ts.isJsxAttribute(n) && USER_ATTRS.has(n.name.getText()) && n.initializer) {
      const init = ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer;
      const s = init ? staticText(init) : null;
      if (init && s !== null && hasLetters(s)) {
        add(n, 'attribute', `${n.name.getText()}=${s}`);
        seen.add(init);
      }
    } else if (ts.isCallExpression(n)) {
      const callee = n.expression.getText();
      if (
        ANNOUNCERS.has(callee) ||
        /^(window\.|globalThis\.)?(alert|confirm|prompt)$/.test(callee)
      ) {
        for (const a of n.arguments) {
          const s = staticText(a);
          if (s !== null && hasLetters(s)) {
            add(a, 'announcer', s);
            seen.add(a);
          }
        }
      }
      if (
        /(^|\.)(toLocale(Date|Time)?String|DateTimeFormat|NumberFormat|PluralRules|Collator)$/.test(
          callee,
        )
      ) {
        const a = n.arguments[0];
        if (a && ts.isStringLiteralLike(a)) {
          add(a, 'locale', a.text);
          seen.add(a);
        }
      }
    } else if (ts.isNewExpression(n)) {
      const callee = n.expression.getText();
      if (/^Intl\./.test(callee)) {
        const a = n.arguments?.[0];
        if (a && ts.isStringLiteralLike(a)) {
          add(a, 'locale', a.text);
          seen.add(a);
        }
      }
    }
    if (
      (ts.isStringLiteral(n) ||
        ts.isNoSubstitutionTemplateLiteral(n) ||
        ts.isTemplateExpression(n)) &&
      !seen.has(n) &&
      !isCodePosition(n)
    ) {
      const s = staticText(n);
      if (s !== null && sentenceLike(s)) add(n, 'sentence', s);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
