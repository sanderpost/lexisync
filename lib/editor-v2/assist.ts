/**
 * Editor v2 Assist (ED-9+): numbered suggestions for one (key, language),
 * a word diff between the key's source and a TM match's source, and the
 * provenance an accepted suggestion leaves on the revision. Pure helpers.
 */
import type { LiveFinding } from './live-checks';

export type DiffOp = { op: 'eq' | 'del' | 'ins'; text: string };

const MAX_DIFF_TOKENS = 400;

function tokens(s: string): string[] {
  return s.split(/(\s+)/).filter((t) => t.length > 0);
}

function pushOp(out: DiffOp[], op: DiffOp['op'], text: string) {
  const last = out[out.length - 1];
  if (last && last.op === op) last.text += text;
  else out.push({ op, text });
}

/**
 * Word-level diff from `from` (the match's source) to `to` (this key's
 * source): `del` = only in the match, `ins` = only in this key. LCS on
 * whitespace-separated tokens; very long texts fall back to replace-all.
 */
export function wordDiff(from: string, to: string): DiffOp[] {
  const a = tokens(from);
  const b = tokens(to);
  const out: DiffOp[] = [];
  if (a.length * b.length > MAX_DIFF_TOKENS * MAX_DIFF_TOKENS) {
    // Both sides are non-empty here (the product is large).
    return [
      { op: 'del', text: from },
      { op: 'ins', text: to },
    ];
  }
  // lcs[i][j] = LCS length of a[i:] and b[j:]
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pushOp(out, 'eq', a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      pushOp(out, 'del', a[i++]);
    } else {
      pushOp(out, 'ins', b[j++]);
    }
  }
  while (i < a.length) pushOp(out, 'del', a[i++]);
  while (j < b.length) pushOp(out, 'ins', b[j++]);
  return out;
}

export type TmMatch = 'exact' | 'normalized' | 'fuzzy';

/** What an accepted suggestion came from; echoed back on save. */
export type AssistPick =
  | { kind: 'tm'; entryId: string; match: TmMatch; score: number }
  | { kind: 'ai'; model?: string | null; provider?: 'deepl' | 'google' | 'ai-gateway' }
  | { kind: 'duplicate'; keyId: string }
  | { kind: 'glossary'; termId: string };

export type Suggestion = {
  /** 1–9 for Alt+n; null past nine. */
  n: number | null;
  kind: AssistPick['kind'];
  text: string;
  /** 0–100. */
  score: number;
  /** Source text of the match (TM, duplicate), for the diff. */
  matchSource?: string;
  diff?: DiffOp[];
  /** Name of the other key (kind 'duplicate') or the term (kind 'glossary'). */
  ref?: string;
  /** Checks on the suggestion (ED-10: AI output is validated before showing). */
  findings?: LiveFinding[];
  pick: AssistPick;
};

const KIND_ORDER: Record<AssistPick['kind'], number> = { tm: 0, ai: 1, duplicate: 2, glossary: 3 };

/**
 * Order (TM by score, then AI, duplicates, glossary), drop repeated texts
 * (glossary terms excepted: they insert a term, not a whole value) and
 * number the first nine.
 */
export function numberSuggestions(list: Omit<Suggestion, 'n'>[]): Suggestion[] {
  const sorted = [...list].sort(
    (x, y) => KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || y.score - x.score,
  );
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of sorted) {
    if (s.kind !== 'glossary') {
      const provider =
        s.kind === 'ai' && s.pick.kind === 'ai' && s.pick.provider ? s.pick.provider : '';
      const key = provider ? `ai:${provider}:${s.text}` : s.text;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push({ ...s, n: out.length < 9 ? out.length + 1 : null });
  }
  return out;
}

/** TM score for an exact/normalized hit or a pg_trgm similarity (0–1). */
export function tmScore(match: TmMatch, similarity = 1): number {
  if (match === 'exact') return 100;
  if (match === 'normalized') return 99;
  return Math.min(98, Math.max(0, Math.round(similarity * 100)));
}

export type AssistProvenance = {
  origin: 'human' | 'memory' | 'ai';
  provenance: Record<string, unknown>;
};

/**
 * Origin + revision provenance for a save that started from a suggestion.
 * Unedited TM text is origin memory, unedited AI text origin ai; once the
 * translator changes it, it is their text (origin human) and the
 * provenance keeps where it came from.
 */
export function assistProvenance(pick: AssistPick, edited: boolean): AssistProvenance {
  const base = { assist: pick.kind, edited };
  if (pick.kind === 'tm') {
    return {
      origin: edited ? 'human' : 'memory',
      provenance: {
        ...base,
        provider: 'tm',
        memoryEntryId: pick.entryId,
        memoryMatch: pick.match,
        score: pick.score,
      },
    };
  }
  if (pick.kind === 'ai') {
    return {
      origin: edited ? 'human' : 'ai',
      provenance: {
        ...base,
        provider: pick.provider ?? 'ai-gateway',
        model: pick.model ?? undefined,
      },
    };
  }
  if (pick.kind === 'duplicate') {
    return { origin: 'human', provenance: { ...base, propagatedFrom: pick.keyId } };
  }
  return { origin: 'human', provenance: { ...base, glossaryTermId: pick.termId } };
}

/** Validate an `assist` object posted with a save; null when absent or malformed. */
export function parseAssistPick(raw: unknown): AssistPick | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200;
  if (r.kind === 'tm') {
    if (!str(r.entryId)) return null;
    if (r.match !== 'exact' && r.match !== 'normalized' && r.match !== 'fuzzy') return null;
    if (typeof r.score !== 'number' || !(r.score >= 0 && r.score <= 100)) return null;
    return { kind: 'tm', entryId: r.entryId as string, match: r.match, score: r.score };
  }
  if (r.kind === 'ai') {
    const model = str(r.model) ? (r.model as string) : null;
    const provider =
      r.provider === 'deepl' || r.provider === 'google' || r.provider === 'ai-gateway'
        ? r.provider
        : undefined;
    return provider ? { kind: 'ai', model, provider } : { kind: 'ai', model };
  }
  if (r.kind === 'duplicate') {
    return str(r.keyId) ? { kind: 'duplicate', keyId: r.keyId as string } : null;
  }
  if (r.kind === 'glossary') {
    return str(r.termId) ? { kind: 'glossary', termId: r.termId as string } : null;
  }
  return null;
}
