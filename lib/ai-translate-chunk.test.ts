import { describe, it, expect } from 'vitest';
import { chunkTranslateItems } from './ai-translate';

describe('chunkTranslateItems', () => {
  it('keeps small sets in one chunk', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      key: `k${i}`,
      source: `Hello ${i}`,
    }));
    expect(chunkTranslateItems(items)).toHaveLength(1);
  });

  it('splits when maxKeys exceeded', () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      key: `k${i}`,
      source: `Hello ${i}`,
    }));
    const chunks = chunkTranslateItems(items, { maxKeys: 20, charBudget: 1_000_000 });
    expect(chunks.length).toBe(3);
    expect(chunks[0]).toHaveLength(20);
    expect(chunks[2]).toHaveLength(10);
  });
});
