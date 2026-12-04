/**
 * ED-P1: draft values (contentStatus = draft) are never published. The key
 * is left out of that language's CDN slice, so the i18next fallback
 * language applies. Rows without a contentStatus (1.x data) are active.
 */
export function isPublishable(t: { contentStatus?: string | null }): boolean {
  return t.contentStatus !== 'draft';
}
