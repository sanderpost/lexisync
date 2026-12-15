'use strict';

/**
 * CLDR plural gaps for i18next suffix keys.
 *
 * i18next 27 falls back to the same language's `_other` key when a CLDR
 * category (for example Polish `many`) has no `_zero|_one|_two|_few|_many|_other`
 * form. `Intl.PluralRules(lang).resolvedOptions().pluralCategories` is the
 * list of categories that language needs. This module is the shared check
 * for the editor and the CLI (`lexisync/plurals`).
 */

const SUFFIX = /^(.+?)_(ordinal_)?(zero|one|two|few|many|other)$/;
const CATEGORY_SET = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

/** Categories `lang` needs, in the order Intl.PluralRules reports. */
function pluralCategories(lang, ordinal) {
  const type = ordinal ? 'ordinal' : 'cardinal';
  try {
    return new Intl.PluralRules(lang, { type }).resolvedOptions().pluralCategories;
  } catch {
    return new Intl.PluralRules('en', { type }).resolvedOptions().pluralCategories;
  }
}

/**
 * CLDR categories missing from one pluralised key.
 *
 * `present` is the forms that exist: category names (`'one'`) or full
 * identifiers (`'files_one'`). An empty translation does not count; the
 * caller omits it. Unknown tokens are ignored. Returns the missing
 * categories in `pluralCategories` order. An unknown language tag uses
 * English rules.
 *
 * @param {string} lang
 * @param {Iterable<string>} present
 * @param {{ ordinal?: boolean }} [options]
 * @returns {string[]}
 */
function missingPluralCategories(lang, present, options) {
  const have = new Set();
  for (const item of present) {
    const raw = String(item);
    const parsed = SUFFIX.exec(raw);
    if (parsed) have.add(parsed[3]);
    else if (CATEGORY_SET.has(raw)) have.add(raw);
  }
  const required = pluralCategories(lang, !!(options && options.ordinal));
  return required.filter((category) => !have.has(category));
}

function walkStrings(data, prefix, out) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  for (const key of Object.keys(data)) {
    const value = data[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.push([path, value]);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      walkStrings(value, path, out);
    }
  }
}

/**
 * Pluralised keys in one locale JSON object (nested or flat) whose filled
 * suffix forms do not cover the CLDR categories of `lang`.
 *
 * A key is pluralised when it has an `_other` form or at least two suffix
 * forms. A lone `phase_one` stays a plain key. An empty string is a missing
 * form. Ordinal keys (`_ordinal_one`, …) use ordinal rules.
 *
 * @param {string} lang
 * @param {unknown} data
 * @returns {{ key: string, ordinal: boolean, missing: string[] }[]}
 */
function missingPluralsInLocale(lang, data) {
  const entries = [];
  walkStrings(data, '', entries);
  /** @type {Map<string, { key: string, ordinal: boolean, forms: Set<string>, filled: Set<string> }>} */
  const groups = new Map();
  for (const [path, value] of entries) {
    const parsed = SUFFIX.exec(path);
    if (!parsed) continue;
    const ordinal = !!parsed[2];
    const id = `${ordinal ? 'o' : 'c'}:${parsed[1]}`;
    let group = groups.get(id);
    if (!group) {
      group = { key: parsed[1], ordinal, forms: new Set(), filled: new Set() };
      groups.set(id, group);
    }
    group.forms.add(parsed[3]);
    if (value.trim()) group.filled.add(parsed[3]);
  }
  const items = [];
  for (const group of groups.values()) {
    if (!group.forms.has('other') && group.forms.size < 2) continue;
    const missing = pluralCategories(lang, group.ordinal).filter(
      (category) => !group.filled.has(category),
    );
    if (missing.length) items.push({ key: group.key, ordinal: group.ordinal, missing });
  }
  // Ordinal groups sort after cardinal groups with the same base.
  return items
    .map((item) => ({ item, sort: `${item.ordinal ? '1' : '0'}${item.key}` }))
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .map((ranked) => ranked.item);
}

/**
 * @param {string} lang
 * @param {{ key: string, ordinal?: boolean, missing: readonly string[] }[]} items
 */
function formatMissingPluralSummary(lang, items) {
  const lines = [`missing plural forms (${lang}): ${items.length}`];
  for (const item of items) {
    const name = item.ordinal ? `${item.key} (ordinal)` : item.key;
    lines.push(`  ${name}: ${item.missing.join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * Print the per-language summary. Returns 1 only when `strict` is set and
 * at least one form is missing.
 *
 * @param {string} lang
 * @param {unknown} data
 * @param {{ strict?: boolean }} [options]
 * @returns {0 | 1}
 */
function reportMissingPlurals(lang, data, options) {
  const items = missingPluralsInLocale(lang, data);
  console.log(formatMissingPluralSummary(lang, items));
  if (options && options.strict && items.length) return 1;
  return 0;
}

module.exports = {
  missingPluralCategories,
  missingPluralsInLocale,
  formatMissingPluralSummary,
  reportMissingPlurals,
};
