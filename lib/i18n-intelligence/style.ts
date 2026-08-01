/**
 * Project style guide (Phase 3).
 *
 * Prompt block rendering omits default-valued fields so the prompt is dense
 * but never redundant. The hash uses canonical key order so equal-looking
 * guides hash the same regardless of insertion order.
 */
import { createHash } from 'crypto';
import type { StyleGuide } from './types';

export const DEFAULT_STYLE_GUIDE: StyleGuide = {
  tone: 'neutral',
  formality: 'formal',
  capitalization: 'sentence',
  uiRules: [],
  customNotes: '',
};

const DEFAULTS = DEFAULT_STYLE_GUIDE;

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}

/** Parse + merge with defaults. Wrong-typed individual fields fall back to defaults. */
export function parseStyleGuide(raw: unknown): StyleGuide {
  if (!isPlainObject(raw)) return { ...DEFAULTS, uiRules: [...DEFAULTS.uiRules] };
  const src = raw as Partial<StyleGuide> & { uiRules?: unknown };
  return {
    tone: typeof src.tone === 'string' ? src.tone : DEFAULTS.tone,
    formality: typeof src.formality === 'string' ? src.formality : DEFAULTS.formality,
    capitalization:
      typeof src.capitalization === 'string' ? src.capitalization : DEFAULTS.capitalization,
    uiRules: Array.isArray(src.uiRules)
      ? src.uiRules.filter((v) => typeof v === 'string')
      : [...DEFAULTS.uiRules],
    customNotes: typeof src.customNotes === 'string' ? src.customNotes : DEFAULTS.customNotes,
  };
}

/** Render a prompt block. Default-valued fields are omitted to keep it tight. */
export function styleGuideToPromptBlock(guide: StyleGuide): string {
  const lines: string[] = [];
  if (guide.tone && guide.tone !== DEFAULTS.tone) lines.push(`Tone: ${guide.tone}`);
  if (guide.formality && guide.formality !== DEFAULTS.formality)
    lines.push(`Formality: ${guide.formality}`);
  if (guide.capitalization && guide.capitalization !== DEFAULTS.capitalization)
    lines.push(`Capitalization: ${guide.capitalization}`);
  if (guide.uiRules.length) {
    lines.push('UI rules:');
    for (const r of guide.uiRules) lines.push(`- ${r}`);
  }
  if (guide.customNotes.trim()) lines.push(`Notes: ${guide.customNotes.trim()}`);
  return lines.join('\n');
}

/** Stable hash of the guide contents (canonical key order, 32-char hex). */
export function styleGuideHash(guide: StyleGuide): string {
  const canonical = JSON.stringify({
    tone: guide.tone,
    formality: guide.formality,
    capitalization: guide.capitalization,
    uiRules: guide.uiRules,
    customNotes: guide.customNotes,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 32);
}
