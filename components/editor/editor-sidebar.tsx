'use client';

import type { ReactNode } from 'react';
import { NL } from './copy-nl';

/** Filter sidebar (ED-1 namespaces; ED-6 adds status and signal filters). */
export function EditorSidebar({
  namespaces,
  namespace,
  onNamespaceChange,
  children,
}: {
  namespaces: { name: string; keyCount: number }[];
  namespace: string;
  onNamespaceChange: (ns: string) => void;
  children?: ReactNode;
}) {
  const total = namespaces.reduce((n, ns) => n + ns.keyCount, 0);
  const item = (active: boolean) =>
    `flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm ${
      active ? 'bg-lx-accent/10 font-medium text-lx-accent' : 'text-slate-700 hover:bg-slate-100'
    }`;
  return (
    <div data-testid="editor-sidebar-content" className="space-y-4 p-2">
      <section aria-labelledby="ev2-ns-heading">
        <h2
          id="ev2-ns-heading"
          className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500"
        >
          {NL.namespaces}
        </h2>
        <ul className="space-y-0.5">
          <li>
            <button
              type="button"
              className={item(!namespace)}
              aria-pressed={!namespace}
              onClick={() => onNamespaceChange('')}
            >
              <span>{NL.allNamespaces}</span>
              <span className="text-xs tabular-nums text-slate-500">{total}</span>
            </button>
          </li>
          {namespaces.map((ns) => (
            <li key={ns.name}>
              <button
                type="button"
                className={item(namespace === ns.name)}
                aria-pressed={namespace === ns.name}
                onClick={() => onNamespaceChange(ns.name)}
                data-testid="sidebar-namespace"
              >
                <span className="truncate font-mono text-xs">{ns.name}</span>
                <span className="text-xs tabular-nums text-slate-500">{ns.keyCount}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {children}
    </div>
  );
}
