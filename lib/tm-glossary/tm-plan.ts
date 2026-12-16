/**
 * Preview and apply plan for a TMX import.
 *
 * A pair is the same as one already stored when the normalized source, the
 * normalized target and the language pair match. The same normalized source
 * and languages with a different target is a conflict. `skip` keeps the stored
 * target (or the first target in the file when nothing is stored). `overwrite`
 * keeps the last target in the file.
 */
import type { FormatWarning } from '@/lib/formats/types';
import type { TmxUnit } from '@/lib/formats/tmx';
import { hashTmSource, hashTmText, normalizeTmSource } from '@/lib/i18n-intelligence/tm';
import { mapLanguageCode } from './languages';

export type ConflictChoice = 'skip' | 'overwrite';

export type TmCounts = {
  new: number;
  duplicate: number;
  conflict: number;
  unmapped: number;
  invalid: number;
};

export type TmSample = {
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  targetText: string;
  existingTarget?: string;
};

export type TmExisting = {
  id: string;
  sourceLanguage: string;
  targetLanguage: string;
  sourceHash: string;
  targetText: string;
};

export type TmWrite = {
  sourceLanguage: string;
  targetLanguage: string;
  sourceText: string;
  targetText: string;
  sourceNormalized: string;
  sourceHash: string;
  targetHash: string;
};

export type TmPlan = {
  counts: TmCounts;
  unmappedLanguages: string[];
  warnings: FormatWarning[];
  samples: { new: TmSample[]; duplicate: TmSample[]; conflict: TmSample[] };
  creates: TmWrite[];
  updates: (TmWrite & { id: string })[];
};

const SAMPLE_LIMIT = 8;
const SAMPLE_TEXT = 180;

function clip(value: string): string {
  if (value.length <= SAMPLE_TEXT) return value;
  return `${value.slice(0, SAMPLE_TEXT)}…`;
}

type Mapped = TmxUnit & { sourceLanguage: string; targetLanguage: string };

type Slot = {
  first: Mapped;
  last: Mapped;
  firstNorm: string;
  existing: TmExisting | null;
};

export function planTmImport(input: {
  units: readonly TmxUnit[];
  projectLanguages: readonly string[];
  existing: readonly TmExisting[];
  conflict: ConflictChoice;
}): TmPlan {
  const counts: TmCounts = { new: 0, duplicate: 0, conflict: 0, unmapped: 0, invalid: 0 };
  const samples: TmPlan['samples'] = { new: [], duplicate: [], conflict: [] };
  const unmapped: string[] = [];
  const seenUnmapped = new Set<string>();
  const noteUnmapped = (code: string) => {
    const key = code.trim().replace(/_/g, '-').toLowerCase();
    if (!key || seenUnmapped.has(key)) return;
    seenUnmapped.add(key);
    unmapped.push(code.trim());
  };

  const existingBySlot = new Map<string, TmExisting>();
  for (const row of input.existing) {
    const key = `${row.sourceLanguage}\0${row.targetLanguage}\0${row.sourceHash}`;
    if (!existingBySlot.has(key)) existingBySlot.set(key, row);
  }

  const slots = new Map<string, Slot>();
  const order: string[] = [];

  for (const unit of input.units) {
    const sourceLanguage = mapLanguageCode(unit.sourceLanguage, input.projectLanguages);
    const targetLanguage = mapLanguageCode(unit.targetLanguage, input.projectLanguages);
    if (!sourceLanguage || !targetLanguage) {
      counts.unmapped += 1;
      if (!sourceLanguage) noteUnmapped(unit.sourceLanguage);
      if (!targetLanguage) noteUnmapped(unit.targetLanguage);
      continue;
    }
    if (!unit.sourceText.trim() || !unit.targetText.trim()) {
      counts.invalid += 1;
      continue;
    }
    const mapped: Mapped = { ...unit, sourceLanguage, targetLanguage };
    const sourceHash = hashTmSource(mapped.sourceText);
    const key = `${sourceLanguage}\0${targetLanguage}\0${sourceHash}`;
    const norm = normalizeTmSource(mapped.targetText);
    const stored = existingBySlot.get(key) ?? null;
    const prev = slots.get(key);
    let status: 'new' | 'duplicate' | 'conflict';
    let existingTarget: string | undefined;
    if (!prev) {
      if (!stored) status = 'new';
      else if (normalizeTmSource(stored.targetText) === norm) status = 'duplicate';
      else {
        status = 'conflict';
        existingTarget = stored.targetText;
      }
      slots.set(key, { first: mapped, last: mapped, firstNorm: norm, existing: stored });
      order.push(key);
    } else if (prev.firstNorm === norm) {
      status = 'duplicate';
      prev.last = mapped;
    } else {
      status = 'conflict';
      existingTarget =
        stored && normalizeTmSource(stored.targetText) !== norm
          ? stored.targetText
          : prev.first.targetText;
      prev.last = mapped;
    }
    counts[status] += 1;
    const bucket = samples[status];
    if (bucket.length < SAMPLE_LIMIT) {
      bucket.push({
        sourceLanguage,
        targetLanguage,
        sourceText: clip(mapped.sourceText),
        targetText: clip(mapped.targetText),
        ...(existingTarget !== undefined ? { existingTarget: clip(existingTarget) } : {}),
      });
    }
  }

  const creates: TmWrite[] = [];
  const updates: TmPlan['updates'] = [];
  for (const key of order) {
    const slot = slots.get(key);
    if (!slot) continue;
    const winner = input.conflict === 'overwrite' ? slot.last : slot.first;
    const write = toWrite(winner);
    if (!slot.existing) {
      creates.push(write);
      continue;
    }
    if (normalizeTmSource(slot.existing.targetText) === normalizeTmSource(winner.targetText))
      continue;
    if (input.conflict === 'overwrite') updates.push({ ...write, id: slot.existing.id });
  }

  const warnings: FormatWarning[] = [];
  if (unmapped.length) {
    warnings.push({
      code: 'unmapped_language',
      message: `Languages not in this project were left out: ${unmapped.join(', ')}.`,
    });
  }
  if (counts.invalid) {
    warnings.push({
      code: 'empty_segment',
      message: `${counts.invalid} empty segments were left out.`,
    });
  }
  return { counts, unmappedLanguages: unmapped, warnings, samples, creates, updates };
}

function toWrite(unit: Mapped): TmWrite {
  return {
    sourceLanguage: unit.sourceLanguage,
    targetLanguage: unit.targetLanguage,
    sourceText: unit.sourceText,
    targetText: unit.targetText,
    sourceNormalized: normalizeTmSource(unit.sourceText),
    sourceHash: hashTmSource(unit.sourceText),
    targetHash: hashTmText(unit.targetText),
  };
}
