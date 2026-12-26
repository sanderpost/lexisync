'use client';

import { useCallback, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useEditorT } from '@/components/editor/use-editor-t';

export type ConnectSnippetTab = 'cli' | 'react' | 'i18next';

/**
 * UX-05: tabbed, pre-filled, copyable connect snippets (CLI / React / i18next).
 * Used by the pre-publish Quickstart (step 3) and the post-publish
 * "Connect your app (CLI & SDK)" card.
 */
export function ConnectSnippets({
  idPrefix,
  tabs,
  snippets,
}: {
  idPrefix: string;
  tabs: ConnectSnippetTab[];
  snippets: Record<ConnectSnippetTab, string>;
}) {
  const t = useEditorT();
  const [active, setActive] = useState<ConnectSnippetTab>(tabs[0]);
  const [copied, setCopied] = useState<ConnectSnippetTab | null>(null);
  const current = tabs.includes(active) ? active : tabs[0];

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(snippets[current]);
      setCopied(current);
      window.setTimeout(() => setCopied((cur) => (cur === current ? null : cur)), 2000);
    } catch {
      // Ignore clipboard errors in restricted environments.
    }
  }, [snippets, current]);

  return (
    <div
      data-testid={`${idPrefix}-snippets`}
      className="rounded-lg border border-lx-line bg-slate-50 dark:bg-lx-canvas"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lx-line px-2.5 py-1.5">
        <div role="tablist" className="flex flex-wrap items-center gap-1">
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`${idPrefix}-tab-${tab}`}
              aria-selected={current === tab}
              aria-controls={`${idPrefix}-panel`}
              data-testid={`${idPrefix}-tab-${tab}`}
              onClick={() => setActive(tab)}
              className={
                current === tab
                  ? 'rounded-md bg-lx-accent px-2.5 py-1 text-xs font-medium text-lx-accent-ink'
                  : 'rounded-md border border-lx-line bg-white px-2.5 py-1 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:bg-lx-surface dark:hover:bg-lx-surface-hover'
              }
            >
              {tab === 'cli'
                ? t('overview.connectTabCli')
                : tab === 'react'
                  ? t('overview.connectTabReact')
                  : t('overview.connectTabI18next')}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid={`${idPrefix}-copy`}
          onClick={() => void copy()}
          className="inline-flex items-center gap-1 rounded border border-lx-line bg-white px-2 py-0.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
        >
          {copied === current ? (
            <Check size={12} aria-hidden="true" />
          ) : (
            <Copy size={12} aria-hidden="true" />
          )}
          {copied === current ? t('overview.copiedSnippet') : t('overview.copySnippetAction')}
        </button>
      </div>
      <div
        role="tabpanel"
        id={`${idPrefix}-panel`}
        aria-labelledby={`${idPrefix}-tab-${current}`}
        data-testid={`${idPrefix}-panel`}
        data-snippet={current}
      >
        <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-lx-ink">
          {snippets[current]}
        </pre>
      </div>
    </div>
  );
}
