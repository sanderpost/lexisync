import { describe, it, expect } from 'vitest';
import { isTransientError } from './provider';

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
