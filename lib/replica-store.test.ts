import { describe, expect, it } from 'vitest';
import { parseStoreKind } from './replica-store';

describe('replica store selection (P1-07)', () => {
  it('defaults to memory and only "postgres" selects postgres', () => {
    expect(parseStoreKind(undefined)).toBe('memory');
    expect(parseStoreKind('')).toBe('memory');
    expect(parseStoreKind('memory')).toBe('memory');
    expect(parseStoreKind('redis')).toBe('memory');
    expect(parseStoreKind(' Postgres ')).toBe('postgres');
  });
});
