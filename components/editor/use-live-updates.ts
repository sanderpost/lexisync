'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LIVE_POLL_MS, type CellChange, type PresenceEntry } from '@/lib/editor-v2/live';

type Body = { changes: CellChange[]; cursor: string; more?: boolean; presence: PresenceEntry[] };

/**
 * ED-19: poll /api/catalog/changes every 15 s (skipped while the tab is
 * hidden), right away when the edited cell changes (presence), and again at
 * once while the server says there is more. `onChanges` gets every batch with
 * the time its request started.
 */
export function useLiveUpdates(
  projectId: string,
  enabled: boolean,
  editing: string | null,
  onChanges: (changes: CellChange[], fetchedAt: number) => void,
) {
  const [presence, setPresence] = useState<PresenceEntry[]>([]);
  const client = useRef(Math.random().toString(36).slice(2, 12));
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);
  const again = useRef(false);
  const latest = useRef({ editing, onChanges });
  latest.current = { editing, onChanges };

  const poll = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    again.current = false;
    try {
      for (let round = 0; round < 10; round++) {
        const params = new URLSearchParams({ projectId, client: client.current });
        if (cursor.current) params.set('since', cursor.current);
        if (latest.current.editing) params.set('editing', latest.current.editing);
        const fetchedAt = Date.now();
        const res = await fetch(`/api/catalog/changes?${params.toString()}`).catch(() => null);
        if (!res?.ok) return;
        const body = (await res.json().catch(() => null)) as Body | null;
        if (!body || !Array.isArray(body.changes)) return;
        cursor.current = body.cursor;
        setPresence(Array.isArray(body.presence) ? body.presence : []);
        if (body.changes.length) latest.current.onChanges(body.changes, fetchedAt);
        if (!body.more) return;
      }
    } finally {
      busy.current = false;
      // The edited cell changed while a poll was running: report it now.
      if (again.current) void pollRef.current();
    }
  }, [projectId]);
  const pollRef = useRef(poll);
  pollRef.current = poll;

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void poll();
    }, LIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, poll]);

  // First poll, and presence right away when the edited cell changes.
  useEffect(() => {
    if (enabled) void poll();
  }, [enabled, editing, poll]);

  return { presence: enabled ? presence : [] };
}
