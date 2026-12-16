/**
 * Match a language code from TMX or TBX to a language on the project.
 * `en_US` matches `en-US`. `en-US` does not match `en`. The project's own
 * spelling is returned so the stored code stays the one the project uses.
 */
export function mapLanguageCode(raw: string, projectLanguages: readonly string[]): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === '*all*') return null;
  const fold = trimmed.replace(/_/g, '-').toLowerCase();
  for (const code of projectLanguages) {
    if (code.trim().replace(/_/g, '-').toLowerCase() === fold) return code;
  }
  return null;
}
