/**
 * Editor v2 duplicate source detection (ED-12). Keys whose reference value
 * normalises to the same TM hash (lib/i18n-intelligence/tm) form a group,
 * across namespaces. Decision 4: copy with an offer, never a runtime link.
 */
import { hashTmSource } from '@/lib/i18n-intelligence/tm';

/** keyId → every keyId in its group (itself included); only groups of 2+. */
export function duplicateGroups(rows: { keyId: string; value: string | null }[]) {
  const byHash = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.value?.trim()) continue;
    const h = hashTmSource(r.value);
    byHash.set(h, [...(byHash.get(h) ?? []), r.keyId]);
  }
  const out = new Map<string, string[]>();
  for (const ids of byHash.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) out.set(id, ids);
  }
  return out;
}

export type PropagationTarget = { keyId: string; current: string | null };

/**
 * Which keys a propagated value is written to: empty ones always, keys with
 * a different translation only when chosen explicitly; equal ones are left.
 */
export function planPropagation(
  value: string,
  targets: PropagationTarget[],
  overwrite: ReadonlySet<string> = new Set(),
): { write: string[]; skippedDifferent: string[]; unchanged: string[] } {
  const write: string[] = [];
  const skippedDifferent: string[] = [];
  const unchanged: string[] = [];
  for (const t of targets) {
    const cur = t.current ?? '';
    if (cur === value) unchanged.push(t.keyId);
    else if (!cur.trim() || overwrite.has(t.keyId)) write.push(t.keyId);
    else skippedDifferent.push(t.keyId);
  }
  return { write, skippedDifferent, unchanged };
}
