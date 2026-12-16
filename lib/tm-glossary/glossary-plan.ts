/**
 * Preview and apply plan for a glossary import (CSV or TBX), same idea as the TMX plan.
 *
 * A term is stored once per (sourceTerm, language). A file term matches a stored
 * term when the source term and the language match. It is a duplicate when
 * target, kind, caseSensitive, notes and enabled are the same, else a conflict:
 * skip keeps the stored term, overwrite replaces it with the last one in the file.
 * Inside the file, skip keeps the first term for a key and overwrite the last.
 * A language the project does not have is reported and left out. A blank
 * language means every target language.
 */
import type { FormatWarning } from '@/lib/formats/types';
import type { GlossaryFileTerm, GlossaryKind } from '@/lib/formats/glossary-csv';
import { mapLanguageCode } from './languages';

export type ConflictChoice = 'skip' | 'overwrite';

export type GlossaryCounts = {
  new: number;
  duplicate: number;
  conflict: number;
  unmapped: number;
  invalid: number;
};

export type GlossarySample = {
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: GlossaryKind;
  existingTarget?: string | null;
  existingKind?: string;
};

export type GlossaryExisting = {
  id: string;
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: string;
  caseSensitive: boolean;
  notes: string | null;
  enabled: boolean;
};

export type GlossaryWrite = {
  sourceTerm: string;
  languageCode: string | null;
  targetTerm: string | null;
  kind: GlossaryKind;
  caseSensitive: boolean;
  notes: string | null;
  enabled: boolean;
};

export type GlossaryPlan = {
  counts: GlossaryCounts;
  unmappedLanguages: string[];
  warnings: FormatWarning[];
  samples: { new: GlossarySample[]; duplicate: GlossarySample[]; conflict: GlossarySample[] };
  creates: GlossaryWrite[];
  updates: (GlossaryWrite & { id: string })[];
};

const SAMPLE_LIMIT = 8;
const SAMPLE_TEXT = 180;

function clip(value: string): string {
  return value.length <= SAMPLE_TEXT ? value : `${value.slice(0, SAMPLE_TEXT)}…`;
}

function same(a: GlossaryWrite, b: Omit<GlossaryExisting, 'id'>): boolean {
  return (
    (a.targetTerm ?? '') === (b.targetTerm ?? '') &&
    a.kind === b.kind &&
    a.caseSensitive === b.caseSensitive &&
    (a.notes ?? '') === (b.notes ?? '') &&
    a.enabled === b.enabled
  );
}

function keyOf(sourceTerm: string, languageCode: string | null): string {
  return `${sourceTerm}\0${languageCode ?? ''}`;
}

export function planGlossaryImport(input: {
  terms: readonly GlossaryFileTerm[];
  projectLanguages: readonly string[];
  sourceLanguage: string;
  existing: readonly GlossaryExisting[];
  conflict: ConflictChoice;
}): GlossaryPlan {
  const counts: GlossaryCounts = { new: 0, duplicate: 0, conflict: 0, unmapped: 0, invalid: 0 };
  const samples: GlossaryPlan['samples'] = { new: [], duplicate: [], conflict: [] };
  const unmapped: string[] = [];
  const seenUnmapped = new Set<string>();
  const noteUnmapped = (code: string) => {
    const key = code.trim().replace(/_/g, '-').toLowerCase();
    if (!key || seenUnmapped.has(key)) return;
    seenUnmapped.add(key);
    unmapped.push(code.trim());
  };

  const existingByKey = new Map<string, GlossaryExisting>();
  for (const row of input.existing) {
    const language = row.languageCode
      ? (mapLanguageCode(row.languageCode, input.projectLanguages) ?? row.languageCode)
      : null;
    const key = keyOf(row.sourceTerm, language);
    if (!existingByKey.has(key)) existingByKey.set(key, row);
  }

  const slots = new Map<
    string,
    { first: GlossaryWrite; last: GlossaryWrite; existing: GlossaryExisting | null }
  >();
  const order: string[] = [];
  const sourceFold = input.sourceLanguage.trim().replace(/_/g, '-').toLowerCase();

  for (const term of input.terms) {
    const sourceTerm = term.sourceTerm.trim();
    if (!sourceTerm) {
      counts.invalid += 1;
      continue;
    }
    let languageCode: string | null = null;
    if (term.languageCode.trim()) {
      languageCode = mapLanguageCode(term.languageCode, input.projectLanguages);
      const fold = term.languageCode.trim().replace(/_/g, '-').toLowerCase();
      // The source language is not a target language.
      if (!languageCode || fold === sourceFold) {
        counts.unmapped += 1;
        noteUnmapped(term.languageCode);
        continue;
      }
    }
    const write: GlossaryWrite = {
      sourceTerm,
      languageCode,
      targetTerm: term.kind === 'forbidden' ? null : term.targetTerm.trim() || null,
      kind: term.kind,
      caseSensitive: term.caseSensitive,
      notes: term.notes.trim() || null,
      enabled: term.enabled,
    };
    if (write.kind !== 'forbidden' && !write.targetTerm) {
      counts.invalid += 1;
      continue;
    }
    const key = keyOf(sourceTerm, languageCode);
    const stored = existingByKey.get(key) ?? null;
    const prev = slots.get(key);
    let status: 'new' | 'duplicate' | 'conflict';
    let against: Omit<GlossaryExisting, 'id'> | null = null;
    if (!prev) {
      if (!stored) status = 'new';
      else if (same(write, stored)) status = 'duplicate';
      else {
        status = 'conflict';
        against = stored;
      }
      slots.set(key, { first: write, last: write, existing: stored });
      order.push(key);
    } else if (same(write, prev.first)) {
      status = 'duplicate';
      prev.last = write;
    } else {
      status = 'conflict';
      against = stored && !same(write, stored) ? stored : prev.first;
      prev.last = write;
    }
    counts[status] += 1;
    const bucket = samples[status];
    if (bucket.length < SAMPLE_LIMIT) {
      bucket.push({
        sourceTerm: clip(sourceTerm),
        languageCode,
        targetTerm: write.targetTerm === null ? null : clip(write.targetTerm),
        kind: write.kind,
        ...(against
          ? {
              existingTarget: against.targetTerm === null ? null : clip(against.targetTerm),
              existingKind: against.kind,
            }
          : {}),
      });
    }
  }

  const creates: GlossaryWrite[] = [];
  const updates: GlossaryPlan['updates'] = [];
  for (const key of order) {
    const slot = slots.get(key);
    if (!slot) continue;
    const winner = input.conflict === 'overwrite' ? slot.last : slot.first;
    if (!slot.existing) {
      creates.push(winner);
      continue;
    }
    if (same(winner, slot.existing)) continue;
    if (input.conflict === 'overwrite') updates.push({ ...winner, id: slot.existing.id });
  }

  const warnings: FormatWarning[] = [];
  if (unmapped.length) {
    warnings.push({
      code: 'unmapped_language',
      message: `Languages that are not a target language of this project were left out: ${unmapped.join(', ')}.`,
    });
  }
  if (counts.invalid) {
    warnings.push({
      code: 'invalid_term',
      message: `${counts.invalid} incomplete terms were left out.`,
    });
  }
  return { counts, unmappedLanguages: unmapped, warnings, samples, creates, updates };
}
