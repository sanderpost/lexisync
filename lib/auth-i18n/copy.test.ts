import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { applyAllow, scanSource, type Allow } from '@/lib/editor-v2/test/hardcoded-scan';
import { diffLocales, flattenCopy } from '@/lib/editor-v2/test/locale-diff';
import { AUTH_NS, authResources, authText, resolveAuthLang } from './index';
import { en } from './en';
import { nl } from './nl';
import { resetMailText } from '@/lib/password-reset';

const root = path.resolve(__dirname, '../..');
const EN = flattenCopy(en);
const NL = flattenCopy(nl);

/** Files that render or send auth copy. */
const AUTH_FILES = [
  'app/login/page.tsx',
  'app/login/two-factor/page.tsx',
  'app/forgot-password/page.tsx',
  'app/reset-password/page.tsx',
  'components/auth-nav.tsx',
  'lib/password-reset.ts',
  'lib/members.ts',
  'lib/notifications.ts',
  'components/members-panel.tsx',
  'components/notification-bell.tsx',
  'components/notification-preferences-panel.tsx',
  'components/review-queue-threshold.tsx',
  'components/language-review-required.tsx',
  'components/import-panel.tsx',
  'components/export-panel.tsx',
  'components/project-backup-panel.tsx',
  'components/project-restore-panel.tsx',
  'components/notification-targets-panel.tsx',
  'app/api/account/notification-preferences/route.ts',
  'app/api/notifications/route.ts',
  'components/org-api-keys.tsx',
  'components/totp-panel.tsx',
  'app/invite/page.tsx',
  'app/api/auth/password-reset/request/route.ts',
];

const ALLOW: readonly Allow[] = [
  { file: 'app/login/page.tsx', includes: 'LX', reason: 'logo letters, language-neutral' },
  {
    file: 'app/login/two-factor/page.tsx',
    includes: 'LX',
    reason: 'logo letters, language-neutral',
  },
  {
    file: 'app/reset-password/page.tsx',
    includes: 'reset.mismatch',
    reason: 'copy key passed to setError; rendered with t()',
  },
  { file: 'components/auth-nav.tsx', includes: 'user', reason: 'auth status state value' },
  { file: 'components/auth-nav.tsx', includes: 'guest', reason: 'auth status state value' },
];

/** Literal `t('key')` calls, plus the keys looked up through `authText`. */
function usedKeys(file: string): string[] {
  const src = ts.createSourceFile(
    file,
    readFileSync(path.join(root, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const keys: string[] = [];
  const visit = (n: ts.Node) => {
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      (n.expression.text === 't' || n.expression.text === 'authText') &&
      n.arguments.length > 0
    ) {
      const arg = n.expression.text === 'authText' ? n.arguments[1] : n.arguments[0];
      if (arg && ts.isStringLiteral(arg)) keys.push(arg.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return keys;
}

describe('auth copy: EN and NL are complete and equal in shape', () => {
  it('every auth key exists in both locales, with the same {{variables}} and no empty values', () => {
    // Fails with one line per problem, e.g. `nl: missing key "reset.title"`.
    expect([...diffLocales(EN, NL, 'nl'), ...diffLocales(NL, EN, 'en')].sort()).toEqual([]);
    expect(Object.keys(EN).sort()).toEqual(Object.keys(NL).sort());
    expect(Object.values(EN).every((v) => v.trim())).toBe(true);
    expect(Object.values(NL).every((v) => v.trim())).toBe(true);
  });

  it('is registered as the bundled `auth` namespace', () => {
    expect(authResources.en[AUTH_NS]).toBe(en);
    expect(authResources.nl[AUTH_NS]).toBe(nl);
  });

  it('the checker reports a missing or untranslated auth key', () => {
    const drop = (o: Record<string, string>, k: string) =>
      Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));
    expect(diffLocales(EN, drop(NL, 'reset.title'), 'nl')).toEqual([
      'nl: missing key "reset.title"',
    ]);
    expect(diffLocales(NL, drop(EN, 'forgot.title'), 'en')).toEqual([
      'en: missing key "forgot.title"',
    ]);
  });

  it('every key used by the auth pages and emails exists in both locales', () => {
    const missing: string[] = [];
    let count = 0;
    for (const file of AUTH_FILES) {
      for (const key of usedKeys(file)) {
        count++;
        if (!(key in EN)) missing.push(`${file}: en missing "${key}"`);
        if (!(key in NL)) missing.push(`${file}: nl missing "${key}"`);
      }
    }
    expect(count).toBeGreaterThan(30);
    expect(missing).toEqual([]);
  });

  it('the auth pages use i18n keys without inline defaultValue copy', () => {
    for (const file of AUTH_FILES.filter((f) => f.endsWith('.tsx'))) {
      expect(readFileSync(path.join(root, file), 'utf8'), file).not.toMatch(/defaultValue/);
    }
  });

  it('has no hardcoded user-facing strings on the auth pages or in the reset email', () => {
    const findings = AUTH_FILES.flatMap((f) =>
      scanSource(f, readFileSync(path.join(root, f), 'utf8')),
    );
    expect(
      applyAllow(findings, ALLOW).map((f) => `${f.file}:${f.line} ${f.rule} "${f.text}"`),
    ).toEqual([]);
  });
});

describe('auth language for emails and responses', () => {
  it('prefers the stored user locale, then Accept-Language, then English', () => {
    expect(resolveAuthLang({ stored: 'nl', acceptLanguage: 'en-US' })).toBe('nl');
    expect(resolveAuthLang({ stored: 'en', acceptLanguage: 'nl-NL' })).toBe('en');
    expect(resolveAuthLang({ stored: null, acceptLanguage: 'nl-NL,nl;q=0.9,en;q=0.8' })).toBe('nl');
    expect(resolveAuthLang({ stored: 'de', acceptLanguage: 'fr;q=0.9, nl;q=0.5' })).toBe('nl');
    expect(resolveAuthLang({ stored: null, acceptLanguage: 'de-DE,fr;q=0.8' })).toBe('en');
    expect(resolveAuthLang({})).toBe('en');
  });

  it('writes the reset email from the auth copy in the chosen language', () => {
    expect(resetMailText('https://x/reset', 'en').subject).toBe(en.mail.subject);
    expect(resetMailText('https://x/reset', 'nl').subject).toBe(nl.mail.subject);
    expect(resetMailText('https://x/reset').text).toContain(en.mail.openLink);
    expect(resetMailText('https://x/reset', 'nl').text).toContain('https://x/reset');
    expect(authText('nl', 'forgot.sent')).toBe(nl.forgot.sent);
  });
});

describe('email language order with User.locale', () => {
  it('uses User.locale, then the lexisync.lng cookie, then Accept-Language, then English', () => {
    const all = { userLocale: 'nl', stored: 'en', acceptLanguage: 'en-US' };
    expect(resolveAuthLang(all)).toBe('nl');
    expect(resolveAuthLang({ ...all, userLocale: 'en', stored: 'nl', acceptLanguage: 'nl' })).toBe(
      'en',
    );
    expect(resolveAuthLang({ userLocale: null, stored: 'nl', acceptLanguage: 'en' })).toBe('nl');
    expect(resolveAuthLang({ userLocale: null, stored: null, acceptLanguage: 'nl-BE' })).toBe('nl');
    expect(resolveAuthLang({ userLocale: 'de', stored: 'fr', acceptLanguage: 'de' })).toBe('en');
    expect(resolveAuthLang({})).toBe('en');
  });
});
