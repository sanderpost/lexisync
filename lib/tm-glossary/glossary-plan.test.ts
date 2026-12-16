import { describe, expect, it } from 'vitest';
import { planGlossaryImport, type GlossaryExisting } from './glossary-plan';
import type { GlossaryFileTerm } from '@/lib/formats/glossary-csv';

const term = (p: Partial<GlossaryFileTerm> & { sourceTerm: string }): GlossaryFileTerm => ({
  languageCode: 'nl',
  targetTerm: 'x',
  kind: 'preferred',
  caseSensitive: false,
  notes: '',
  enabled: true,
  ...p,
});

const stored: GlossaryExisting[] = [
  {
    id: 'g1',
    sourceTerm: 'Save',
    languageCode: 'nl',
    targetTerm: 'Opslaan',
    kind: 'preferred',
    caseSensitive: false,
    notes: null,
    enabled: true,
  },
];

const base = { projectLanguages: ['en', 'nl', 'de'], sourceLanguage: 'en', existing: stored };

describe('planGlossaryImport', () => {
  it('counts new, duplicate, conflict and unmapped terms and dedupes inside the file', () => {
    const plan = planGlossaryImport({
      ...base,
      conflict: 'skip',
      terms: [
        term({ sourceTerm: 'Save', targetTerm: 'Opslaan' }),
        term({ sourceTerm: 'Open', targetTerm: 'Openen' }),
        term({ sourceTerm: 'Open', targetTerm: 'Openen' }),
        term({ sourceTerm: 'Open', targetTerm: 'Open maken' }),
        term({ sourceTerm: 'Save', targetTerm: 'Bewaren' }),
        term({ sourceTerm: 'Save', languageCode: 'nl_NL', targetTerm: 'x' }),
        term({ sourceTerm: 'Save', languageCode: 'en', targetTerm: 'x' }),
      ],
    });
    expect(plan.counts).toEqual({ new: 1, duplicate: 2, conflict: 2, unmapped: 2, invalid: 0 });
    expect(plan.unmappedLanguages).toEqual(['nl_NL', 'en']);
    expect(plan.creates.map((c) => c.sourceTerm)).toEqual(['Open']);
    expect(plan.updates).toEqual([]);
  });

  it('overwrite takes the last term in the file and updates stored conflicts', () => {
    const plan = planGlossaryImport({
      ...base,
      conflict: 'overwrite',
      terms: [
        term({ sourceTerm: 'Open', targetTerm: 'Openen' }),
        term({ sourceTerm: 'Open', targetTerm: 'Open maken' }),
        term({ sourceTerm: 'Save', targetTerm: 'Bewaren', kind: 'required' }),
      ],
    });
    expect(plan.creates).toEqual([expect.objectContaining({ targetTerm: 'Open maken' })]);
    expect(plan.updates).toEqual([
      expect.objectContaining({ id: 'g1', targetTerm: 'Bewaren', kind: 'required' }),
    ]);
  });

  it('treats a changed kind, note or flag as a conflict and maps en_US style codes', () => {
    const plan = planGlossaryImport({
      ...base,
      projectLanguages: ['en', 'nl-BE'],
      conflict: 'skip',
      existing: [{ ...stored[0], languageCode: 'nl-BE' }],
      terms: [
        term({ sourceTerm: 'Save', languageCode: 'nl_be', targetTerm: 'Opslaan', enabled: false }),
      ],
    });
    expect(plan.counts.conflict).toBe(1);
    expect(plan.samples.conflict[0]).toMatchObject({ existingTarget: 'Opslaan' });
  });

  it('matches blank language (every language) separately and stores forbidden without target', () => {
    const plan = planGlossaryImport({
      ...base,
      conflict: 'skip',
      terms: [
        term({ sourceTerm: 'Save', languageCode: '', targetTerm: 'Opslaan' }),
        term({ sourceTerm: 'bad', languageCode: 'nl', targetTerm: 'ignored', kind: 'forbidden' }),
      ],
    });
    expect(plan.creates).toEqual([
      expect.objectContaining({ sourceTerm: 'Save', languageCode: null }),
      expect.objectContaining({ sourceTerm: 'bad', kind: 'forbidden', targetTerm: null }),
    ]);
  });
});
