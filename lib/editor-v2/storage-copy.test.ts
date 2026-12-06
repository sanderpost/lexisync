import { describe, expect, it } from 'vitest';
import { STORAGE_COPY, storageCopy } from './storage-copy';

describe('storage-neutral publish copy (ED-25)', () => {
  it('picks Dutch for nl / nl-BE and English otherwise', () => {
    expect(storageCopy('nl')).toBe(STORAGE_COPY.nl);
    expect(storageCopy('NL-be')).toBe(STORAGE_COPY.nl);
    expect(storageCopy('en')).toBe(STORAGE_COPY.en);
    expect(storageCopy('de')).toBe(STORAGE_COPY.en);
    expect(storageCopy(undefined)).toBe(STORAGE_COPY.en);
    expect(storageCopy(null)).toBe(STORAGE_COPY.en);
  });

  it('never names a hosting vendor', () => {
    for (const c of Object.values(STORAGE_COPY)) {
      const text = [c.publishHint, c.confirmUpload, c.uploadIssues('v1', 'x'), c.storageWarning];
      for (const s of text) expect(s).not.toMatch(/vercel/i);
    }
  });

  it('interpolates version and error', () => {
    expect(STORAGE_COPY.en.uploadIssues('production', 'timeout')).toContain('“production”');
    expect(STORAGE_COPY.nl.uploadIssues('production', 'timeout')).toMatch(/timeout$/);
  });
});
