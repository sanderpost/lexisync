'use client';

import { useState, type ReactNode } from 'react';
import { NL } from './copy-nl';

export type PanelTab = 'context' | 'assist' | 'history' | 'comments';

const TABS: PanelTab[] = ['context', 'assist', 'history', 'comments'];

/** Right panel (ED-1): tabs Context, Assist, Historie, Reacties. */
export function EditorRightPanel({
  tab: controlledTab,
  onTabChange,
  context,
  assist,
  history,
  comments,
}: {
  tab?: PanelTab;
  onTabChange?: (t: PanelTab) => void;
  context?: ReactNode;
  assist?: ReactNode;
  history?: ReactNode;
  comments?: ReactNode;
}) {
  const [localTab, setLocalTab] = useState<PanelTab>('context');
  const tab = controlledTab ?? localTab;
  const setTab = (t: PanelTab) => {
    setLocalTab(t);
    onTabChange?.(t);
  };
  const body: Record<PanelTab, ReactNode> = {
    context: context ?? <p className="text-slate-500">{NL.panelEmpty}</p>,
    assist: assist ?? <p className="text-slate-500">{NL.assistLater}</p>,
    history: history ?? <p className="text-slate-500">{NL.historyLater}</p>,
    comments: comments ?? <p className="text-slate-500">{NL.commentsLater}</p>,
  };
  return (
    <div className="flex h-full flex-col" data-testid="editor-right-panel-content">
      <div
        role="tablist"
        aria-label={NL.panelLabel}
        className="flex shrink-0 gap-1 border-b border-lx-line px-2"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          const i = TABS.indexOf(tab);
          const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
          setTab(next);
          document.getElementById(`ev2-tab-${next}`)?.focus();
        }}
      >
        {TABS.map((t) => (
          <button
            key={t}
            id={`ev2-tab-${t}`}
            role="tab"
            type="button"
            aria-selected={tab === t}
            aria-controls={`ev2-tabpanel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-2 py-1.5 text-xs font-medium ${
              tab === t
                ? 'border-lx-accent text-lx-accent'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {NL.panelTabs[t]}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`ev2-tabpanel-${tab}`}
        aria-labelledby={`ev2-tab-${tab}`}
        className="p-3 text-sm"
      >
        {body[tab]}
      </div>
    </div>
  );
}
