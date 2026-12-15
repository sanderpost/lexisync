/**
 * P2-05: whether a write lands as unreviewed.
 *
 * Review is off until a language is marked review-required, so a human edit
 * keeps the status it already had. When the language requires review, a new
 * or changed value is unreviewed (the editor shows that as needs review).
 * An AI write stays unreviewed, as it did before this setting existed.
 */
export function reviewStatusOnWrite(opts: {
  reviewRequired: boolean;
  origin: string;
  existingStatus?: string | null;
  /** True when this write creates the row or replaces its value. */
  changed: boolean;
}): string {
  if (opts.reviewRequired && opts.changed) return 'unreviewed';
  if (opts.origin === 'ai') return 'unreviewed';
  return opts.existingStatus || 'unreviewed';
}
