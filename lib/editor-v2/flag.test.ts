import { afterEach, describe, expect, it } from 'vitest';
import { isEditorV2On } from './flag';

const before = process.env.NEXT_PUBLIC_EDITOR_V2;
afterEach(() => {
  if (before === undefined) delete process.env.NEXT_PUBLIC_EDITOR_V2;
  else process.env.NEXT_PUBLIC_EDITOR_V2 = before;
});

describe('Editor v2 flag', () => {
  it('is on by default; 0 / false / off turn it off', () => {
    expect(isEditorV2On(undefined)).toBe(true);
    expect(isEditorV2On('')).toBe(true);
    expect(isEditorV2On('1')).toBe(true);
    for (const off of ['0', 'false', ' OFF ']) expect(isEditorV2On(off)).toBe(false);
    delete process.env.NEXT_PUBLIC_EDITOR_V2;
    expect(isEditorV2On()).toBe(true);
    process.env.NEXT_PUBLIC_EDITOR_V2 = '0';
    expect(isEditorV2On()).toBe(false);
  });
});
