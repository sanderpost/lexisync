import { describe, it, expect } from 'vitest';
import {
  checkMachineTranslation,
  isTransientError,
  machineTranslationRejectReason,
  redactSecrets,
} from './provider';
import type { GlossaryTerm } from './types';

describe('isTransientError', () => {
  it('treats 429 as transient', () => {
    expect(isTransientError({ status: 429 })).toBe(true);
    expect(isTransientError({ status: 429, message: 'rate' })).toBe(true);
  });

  it('treats 5xx as transient', () => {
    expect(isTransientError({ status: 503 })).toBe(true);
    expect(isTransientError({ status: 500 })).toBe(true);
    expect(isTransientError({ status: 502 })).toBe(true);
  });

  it('treats node network errors as transient', () => {
    expect(isTransientError({ code: 'ECONNRESET' })).toBe(true);
    expect(isTransientError({ code: 'ETIMEDOUT' })).toBe(true);
    expect(isTransientError({ code: 'ENOTFOUND' })).toBe(false); // DNS — not retried
    expect(isTransientError({ code: 'ECONNREFUSED' })).toBe(true);
  });

  it('treats timeout message as transient', () => {
    expect(isTransientError(new Error('request timeout'))).toBe(true);
    expect(isTransientError({ message: 'Request timed out' })).toBe(true);
  });

  it('treats econnreset / econnrefused messages as transient even when code is missing', () => {
    expect(isTransientError(new Error('read ECONNRESET'))).toBe(true);
    expect(isTransientError({ message: 'connect ECONNREFUSED 127.0.0.1:443' })).toBe(true);
  });

  it('treats 400 and 401 as permanent', () => {
    expect(isTransientError({ status: 400 })).toBe(false);
    expect(isTransientError({ status: 401 })).toBe(false);
    expect(isTransientError({ status: 403 })).toBe(false);
    expect(isTransientError({ status: 404 })).toBe(false);
  });

  it('returns false for unknown shapes without recognised markers', () => {
    expect(isTransientError(new Error('something else'))).toBe(false);
    expect(isTransientError(null)).toBe(false);
    expect(isTransientError(undefined)).toBe(false);
  });
});

const term = (partial: Partial<GlossaryTerm> & Pick<GlossaryTerm, 'kind'>): GlossaryTerm => ({
  id: 'g1',
  sourceTerm: 'Checkout',
  targetTerm: 'Afrekenen',
  languageCode: null,
  caseSensitive: false,
  ...partial,
});

describe('machineTranslationRejectReason', () => {
  it('rejects empty text before any other check', () => {
    expect(machineTranslationRejectReason('Hello', '')).toBe('empty');
    expect(machineTranslationRejectReason('Hello', '   ')).toBe('empty');
  });

  it('rejects a placeholder mismatch', () => {
    expect(machineTranslationRejectReason('Hi {{name}}', 'Hoi')).toBe('placeholder_mismatch');
  });

  it('rejects unbalanced ICU or message braces', () => {
    expect(machineTranslationRejectReason('ok', 'broken { still')).toBe('invalid_message_syntax');
  });

  it('rejects a missing ICU plural "other"', () => {
    expect(
      machineTranslationRejectReason(
        '{count, plural, one {# item} other {# items}}',
        '{count, plural, one {# item}}',
      ),
    ).toBe('missing_plural_form');
  });

  it('allows a warning-only plural gap and a markup warning', () => {
    expect(
      machineTranslationRejectReason(
        '{count, plural, one {# item} few {# items} other {# items}}',
        '{count, plural, one {# item} other {# items}}',
      ),
    ).toBeNull();
    expect(machineTranslationRejectReason('Click <b>here</b>', 'Klik hier')).toBeNull();
  });

  it('rejects a required term that was dropped and a forbidden term', () => {
    expect(
      machineTranslationRejectReason('Click Checkout', 'Klik hier', [term({ kind: 'required' })]),
    ).toBe('glossary');
    expect(
      machineTranslationRejectReason('Hello', 'Hello Foo', [
        term({ kind: 'forbidden', sourceTerm: 'Foo', targetTerm: null }),
      ]),
    ).toBe('glossary');
  });

  it('allows a preferred miss and a required term that is present', () => {
    expect(
      machineTranslationRejectReason('Click Checkout', 'Klik hier', [term({ kind: 'preferred' })]),
    ).toBeNull();
    expect(
      machineTranslationRejectReason('Click Checkout', 'Klik op Afrekenen', [
        term({ kind: 'required' }),
      ]),
    ).toBeNull();
  });

  it('allows a clean translation with no glossary', () => {
    expect(machineTranslationRejectReason('Hello', 'Hallo')).toBeNull();
  });
});

describe('redactSecrets', () => {
  it('replaces secrets of 4+ characters and leaves short fragments', () => {
    expect(redactSecrets('key abcd and abcd again', ['abcd'])).toBe(
      'key [redacted] and [redacted] again',
    );
    expect(redactSecrets('abc stays', ['abc', null, undefined, ''])).toBe('abc stays');
  });

  it('strips auth headers and query keys even when the secret is not passed', () => {
    expect(redactSecrets('Authorization: DeepL-Auth-Key secret-value tail')).toBe(
      'Authorization: DeepL-Auth-Key [redacted] tail',
    );
    expect(redactSecrets('X-Goog-Api-Key: secret-value')).toBe('X-Goog-Api-Key: [redacted]');
    expect(redactSecrets('https://example.test/v2?key=secret-value&x=1')).toBe(
      'https://example.test/v2?key=[redacted]&x=1',
    );
  });

  it('returns text that has nothing to redact', () => {
    expect(redactSecrets('plain error', [])).toBe('plain error');
  });
});

describe('checkMachineTranslation', () => {
  const required = term({ kind: 'required', caseSensitive: true });

  it('returns the inflection instead of a glossary reason', () => {
    const out = checkMachineTranslation('Click Checkout', 'Klik op Afrekening', [required]);
    expect(out.reason).toBeNull();
    expect(out.glossaryInflection).toEqual([
      { termId: 'g1', term: 'Checkout', expected: 'Afrekenen', found: 'Afrekening' },
    ]);
    // the strict helper keeps treating it as a glossary failure
    expect(machineTranslationRejectReason('Click Checkout', 'Klik op Afrekening', [required])).toBe(
      'glossary',
    );
  });

  it('keeps a missing term, a forbidden term, placeholders and ICU as reasons', () => {
    expect(checkMachineTranslation('Click Checkout', 'Klik hier', [required]).reason).toBe(
      'glossary',
    );
    expect(
      checkMachineTranslation('Hello', 'Hello Foo', [
        term({ kind: 'forbidden', sourceTerm: 'Foo', targetTerm: null }),
      ]).reason,
    ).toBe('glossary');
    expect(
      checkMachineTranslation('Hi {{name}} Checkout', 'Hoi Afrekening', [required]).reason,
    ).toBe('placeholder_mismatch');
    expect(
      checkMachineTranslation(
        '{count, plural, one {# item} other {# items}}',
        '{count, plural, one {# item}}',
        [term({ kind: 'required', sourceTerm: 'items', targetTerm: 'items' })],
      ).reason,
    ).toBe('missing_plural_form');
  });
});
