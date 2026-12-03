'use client';

import { useSyncExternalStore } from 'react';

/** An extra command for the Cmd/Ctrl+K palette (e.g. editor commands, ED-3). */
export type PaletteAction = { id: string; label: string; hint?: string; run: () => void };

let owners = new Map<string, PaletteAction[]>();
let snapshot: PaletteAction[] = [];
const listeners = new Set<() => void>();

function emit() {
  snapshot = [...owners.values()].flat();
  for (const l of listeners) l();
}

/** Register actions under an owner; returns the unregister function. */
export function registerPaletteActions(owner: string, actions: PaletteAction[]): () => void {
  owners = new Map(owners).set(owner, actions);
  emit();
  return () => {
    if (owners.get(owner) !== actions) return;
    owners = new Map(owners);
    owners.delete(owner);
    emit();
  };
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

const getSnapshot = () => snapshot;
const EMPTY: PaletteAction[] = [];
const getServerSnapshot = () => EMPTY;

export function usePaletteActions(): PaletteAction[] {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
