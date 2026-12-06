import { describe, expect, it } from 'vitest';
import { LABEL_VALUE_MAX, labelValue, rowLabel } from './a11y';

describe('a11y helpers (ED-20)', () => {
  it('row label: key, language, status, value', () => {
    expect(
      rowLabel({
        identifier: 'save',
        lang: 'nl',
        status: 'Gereviewd',
        value: 'Opslaan',
        emptyLabel: 'leeg',
      }),
    ).toBe('save · nl · Gereviewd · Opslaan');
    expect(
      rowLabel({
        identifier: 'save',
        lang: 'en',
        status: 'Gereviewd',
        value: '  Save\n  all ',
        sourceLabel: 'bron',
        emptyLabel: 'leeg',
      }),
    ).toBe('save · en (bron) · Gereviewd · Save all');
    expect(
      rowLabel({
        identifier: 'k',
        lang: 'de',
        status: 'Niet vertaald',
        value: ' ',
        emptyLabel: 'leeg',
      }),
    ).toBe('k · de · Niet vertaald · leeg');
  });

  it('long values are shortened', () => {
    const v = labelValue('x'.repeat(500));
    expect(v).toHaveLength(LABEL_VALUE_MAX);
    expect(v.endsWith('…')).toBe(true);
    expect(labelValue('abc', 2)).toBe('a…');
  });
});
