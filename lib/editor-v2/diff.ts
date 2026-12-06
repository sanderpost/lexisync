/**
 * Editor v2 word diff (ED-16): history entries and stale-source rows show
 * exactly the changed words. Tokens are words with their trailing whitespace,
 * compared without it (whitespace-only changes are not words); an LCS over
 * tokens gives equal / removed / added segments (adjacent ones merged).
 */
export type DiffOp = 'eq' | 'del' | 'add';
export type DiffSegment = { op: DiffOp; text: string };

/** Words with their trailing whitespace (leading whitespace is its own token). */
function tokens(s: string): string[] {
  return s.match(/\S+\s*|\s+/g) ?? [];
}

export function wordDiff(before: string, after: string): DiffSegment[] {
  const a = tokens(before);
  const b = tokens(after);
  const ka = a.map((t) => t.trimEnd());
  const kb = b.map((t) => t.trimEnd());
  // lcs[i][j] = LCS length of a[i..] and b[j..].
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = ka[i] === kb[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out: DiffSegment[] = [];
  const push = (op: DiffOp, text: string) => {
    const last = out[out.length - 1];
    if (last?.op === op) last.text += text;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && ka[i] === kb[j]) {
      push('eq', b[j]);
      i++;
      j++;
    } else if (j < b.length && (i === a.length || lcs[i][j + 1] > lcs[i + 1][j])) {
      push('add', b[j++]);
    } else {
      push('del', a[i++]);
    }
  }
  return tidy(out);
}

/** A replacement (del + add) ending in the same whitespace gives that whitespace back to the text. */
function tidy(segs: DiffSegment[]): DiffSegment[] {
  const out: DiffSegment[] = [];
  for (let k = 0; k < segs.length; k++) {
    const d = segs[k];
    const n = segs[k + 1];
    const ws = /\s+$/.exec(d.text)?.[0];
    if (d.op === 'del' && n?.op === 'add' && ws && n.text.endsWith(ws)) {
      out.push({ op: 'del', text: d.text.slice(0, -ws.length) });
      out.push({ op: 'add', text: n.text.slice(0, -ws.length) });
      const next = segs[k + 2];
      if (next) next.text = ws + next.text;
      else out.push({ op: 'eq', text: ws });
      k++;
    } else out.push(d);
  }
  return out;
}

/** True when the diff has any change. */
export function hasChanges(diff: DiffSegment[]): boolean {
  return diff.some((d) => d.op !== 'eq');
}
