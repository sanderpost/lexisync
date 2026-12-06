/**
 * Editor v2 accessibility helpers (ED-20). Pure.
 */
export const LABEL_VALUE_MAX = 160;

/** Shortens a value for an accessible name (whitespace collapsed). */
export function labelValue(value: string, max = LABEL_VALUE_MAX): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Accessible name of a language row: key, language (source), status and
 * value, e.g. "save · nl · Gereviewd · Opslaan".
 */
export function rowLabel(p: {
  identifier: string;
  lang: string;
  status: string;
  value: string;
  /** Text after the language on the source row, e.g. "bron". */
  sourceLabel?: string;
  /** Said instead of an empty value. */
  emptyLabel: string;
}): string {
  const lang = p.sourceLabel ? `${p.lang} (${p.sourceLabel})` : p.lang;
  const value = labelValue(p.value) || p.emptyLabel;
  return [p.identifier, lang, p.status, value].join(' · ');
}
