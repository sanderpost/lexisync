/**
 * Editor v2 context panel data (ED-16): the revision timeline of one
 * language row with a word diff per entry, the source diff of a stale row
 * (the source revision it was based on → the current source), and the
 * values of the key in the other languages (hidden ones included).
 */
import { wordDiff, type DiffSegment } from './diff';

/** A revision as GET /api/history returns it (source or translation). */
export type Revision = {
  id: string;
  revision: number;
  languageCode: string;
  value: string;
  origin: string;
  actorEmail: string | null;
  sourceRevisionId?: string | null;
  createdAt: string;
};

export type KeyHistory = { sourceRevisions: Revision[]; translationRevisions: Revision[] };

export type TimelineEntry = Revision & {
  /** Change against the previous revision (the first one: against empty). */
  diff: DiffSegment[];
  /** The revision the row holds now (not restorable). */
  current: boolean;
};

/** Newest first; `currentRevisionId` unknown → the newest is current. */
export function timeline(
  revisions: Revision[],
  lang: string,
  currentRevisionId?: string | null,
): TimelineEntry[] {
  const own = revisions
    .filter((r) => r.languageCode === lang)
    .sort((a, b) => b.revision - a.revision);
  const currentId = currentRevisionId ?? own[0]?.id;
  return own.map((r, i) => ({
    ...r,
    diff: wordDiff(own[i + 1]?.value ?? '', r.value),
    current: r.id === currentId,
  }));
}

/** Source diff for a stale row; null when the base revision is unknown. */
export function staleSourceDiff(
  sourceRevisions: Revision[],
  basedOnSourceRevisionId: string | null | undefined,
  currentSource: string,
): { before: string; revision: number; diff: DiffSegment[] } | null {
  if (!basedOnSourceRevisionId) return null;
  const base = sourceRevisions.find((r) => r.id === basedOnSourceRevisionId);
  if (!base) return null;
  return { before: base.value, revision: base.revision, diff: wordDiff(base.value, currentSource) };
}

export type OtherLanguage = {
  code: string;
  value: string;
  /** Not shown in the grid by the current view settings. */
  hidden: boolean;
  /** 1–9 for Alt+n (only languages with a value); null otherwise. */
  n: number | null;
};

/** Every language except the active row: source first, then the project order. */
export function otherLanguages(opts: {
  languages: string[];
  source: string;
  active: string | null;
  hidden: string[];
  translations: Record<string, string | undefined>;
}): OtherLanguage[] {
  const hidden = new Set(opts.hidden);
  const codes = [opts.source, ...opts.languages.filter((c) => c !== opts.source)];
  let n = 0;
  return codes
    .filter((code) => code !== opts.active)
    .map((code) => {
      const value = opts.translations[code] ?? '';
      const numbered = value.trim() !== '' && n < 9;
      if (numbered) n++;
      return { code, value, hidden: hidden.has(code), n: numbered ? n : null };
    });
}

/** One catalog cell to patch after a History restore, so the grid updates without a reload. */
export type RestoreCellPatch = {
  lang: string;
  /** Set only on the restored language (keep the current value for others). */
  value?: string;
  meta: {
    currentRevisionId?: string | null;
    reviewStatus?: 'unreviewed';
    stale?: boolean;
  };
};

/**
 * After a successful restore (ED-16 / ED-26): the restored cell gets the new
 * revision; restoring a target clears stale; restoring the source marks every
 * existing target language stale immediately (the server already did).
 */
export function catalogPatchesAfterRestore(opts: {
  restoredLang: string;
  restoredValue: string;
  sourceLang: string;
  revisionId: string | null;
  /** Languages that already have a translation or meta on this key. */
  keyLangs: string[];
}): RestoreCellPatch[] {
  const patches: RestoreCellPatch[] = [
    {
      lang: opts.restoredLang,
      value: opts.restoredValue,
      meta: {
        currentRevisionId: opts.revisionId,
        reviewStatus: 'unreviewed',
        ...(opts.restoredLang !== opts.sourceLang ? { stale: false } : {}),
      },
    },
  ];
  if (opts.restoredLang === opts.sourceLang) {
    for (const lang of opts.keyLangs) {
      if (lang === opts.sourceLang) continue;
      patches.push({ lang, meta: { stale: true } });
    }
  }
  return patches;
}
