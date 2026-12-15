/**
 * ED-P1: draft values (contentStatus = draft) are never published. The key
 * is left out of that language's CDN slice, so the i18next fallback
 * language applies. Rows without a contentStatus (1.x data) are active.
 */
export function isPublishable(t: { contentStatus?: string | null }): boolean {
  return t.contentStatus !== 'draft';
}

/**
 * P2-05: "only approved" publishes the revision named by approvedRevisionId.
 * No approved revision means the key is left out of that language (the
 * fallback language applies). The caller still publishes the source language
 * from the current value.
 */
export function approvedPublishValue(
  approvedRevisionId: string | null | undefined,
  revisionValues: ReadonlyMap<string, string>,
): { value: string; revisionId: string } | null {
  if (!approvedRevisionId) return null;
  const value = revisionValues.get(approvedRevisionId);
  if (value === undefined) return null;
  return { value, revisionId: approvedRevisionId };
}
