import { can, isLanguageScoped, type Principal } from '@/lib/permissions';

/**
 * What the editor shows as editable (P2-02): computed on the server from the member's role and
 * languages, sent to the grid. The server routes enforce the same rules.
 */
export type EditorAccess = {
  /** Languages (other than the source) whose values this member may edit. '*' = all. */
  translate: '*' | string[];
  /** Languages this member may approve or reopen. '*' = all. */
  review: '*' | string[];
  /** May edit the source language text. */
  source: boolean;
};

export const FULL_ACCESS: EditorAccess = { translate: '*', review: '*', source: true };

function languagesFor(p: Principal, action: 'translate' | 'review'): '*' | string[] {
  if (!can(p, action)) return [];
  if (!isLanguageScoped(p.role)) return '*';
  return [...(p.languages ?? [])];
}

export function editorAccess(p: Principal): EditorAccess {
  return {
    translate: languagesFor(p, 'translate'),
    review: languagesFor(p, 'review'),
    source: can(p, 'keys.write'),
  };
}

const has = (list: '*' | string[], lang: string) =>
  list === '*' || list.some((l) => l.toLowerCase() === lang.toLowerCase());

/** May this member edit the value of `lang`? The source language needs the right to edit keys. */
export function canEditLanguage(a: EditorAccess, lang: string, source: string): boolean {
  if (lang.toLowerCase() === source.toLowerCase()) return a.source;
  return has(a.translate, lang);
}

export function canReviewLanguage(a: EditorAccess, lang: string, source: string): boolean {
  if (lang.toLowerCase() === source.toLowerCase()) return false;
  return has(a.review, lang);
}
