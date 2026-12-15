export function missingPluralCategories(
  lang: string,
  present: Iterable<string>,
  options?: { ordinal?: boolean },
): string[];

export function missingPluralsInLocale(
  lang: string,
  data: unknown,
): { key: string; ordinal: boolean; missing: string[] }[];

export function formatMissingPluralSummary(
  lang: string,
  items: { key: string; ordinal?: boolean; missing: readonly string[] }[],
): string;

export function reportMissingPlurals(
  lang: string,
  data: unknown,
  options?: { strict?: boolean },
): 0 | 1;
