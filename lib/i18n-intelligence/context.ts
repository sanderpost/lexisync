/**
 * Per-item + system context builders (Phase 3).
 *
 * `buildTranslateSystemExtras` produces the system-prompt extras block
 * appended to the gateway prompt (style + glossary, no defaults if empty).
 *
 * `buildItemContext` produces a small per-item context string used in the
 * user prompt for translate requests (key meta + neighbours).
 */
import { glossaryToPromptBlock } from './glossary';
import { styleGuideToPromptBlock } from './style';
import type { GlossaryTerm, StyleGuide } from './types';

export type SystemExtrasInput = {
  styleGuide?: StyleGuide | null;
  glossaryTerms?: GlossaryTerm[] | null;
};

export function buildTranslateSystemExtras(input: SystemExtrasInput): string {
  const sections: string[] = [];
  if (input.styleGuide) {
    const block = styleGuideToPromptBlock(input.styleGuide);
    if (block) sections.push(block);
  }
  if (input.glossaryTerms?.length) {
    const block = glossaryToPromptBlock(input.glossaryTerms);
    if (block) sections.push(block);
  }
  return sections.join('\n\n');
}

export type ItemContextInput = {
  identifier: string;
  namespace?: string | null;
  /** ED-7: developer description and max length of the key. */
  description?: string | null;
  maxLength?: number | null;
  neighbors?: {
    before?: string | null;
    after?: string | null;
  } | null;
};

export function buildItemContext(input: ItemContextInput): string {
  const parts: string[] = [`key: ${input.identifier}`];
  if (input.namespace) parts.push(`namespace: ${input.namespace}`);
  if (input.description) parts.push(`description: ${input.description}`);
  if (input.maxLength) parts.push(`max length: ${input.maxLength} characters`);
  if (input.neighbors?.before) parts.push(`previous key text: ${input.neighbors.before}`);
  if (input.neighbors?.after) parts.push(`next key text: ${input.neighbors.after}`);
  return parts.join('\n');
}
