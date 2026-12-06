'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { NL } from './copy-nl';

export type LegacyView = 'quality' | 'intelligence' | 'releases' | 'stats';

/**
 * Compact Editor v2 top bar (ED-1): breadcrumb, search, language progress
 * chips, Weergave (ED-5) and publish.
 */
export function EditorTopBar({
  projectId,
  projectName,
  search,
  onSearchChange,
  searchRef,
  chips,
  viewButton,
  onPublish,
  publishing,
  publishCounts,
  sidebarCollapsed,
  panelCollapsed,
  onToggleSidebar,
  onTogglePanel,
}: {
  projectId: string;
  projectName: string;
  search: string;
  onSearchChange: (v: string) => void;
  searchRef?: React.Ref<HTMLInputElement>;
  chips?: ReactNode;
  viewButton?: ReactNode;
  onPublish: () => void;
  publishing: boolean;
  /** ED-P1: published vs draft values (drafts are not published). */
  publishCounts?: { published: number; draft: number } | null;
  sidebarCollapsed: boolean;
  panelCollapsed: boolean;
  onToggleSidebar: () => void;
  onTogglePanel: () => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <div
      data-testid="editor-topbar"
      className="flex h-10 shrink-0 items-center gap-2 border-b border-lx-line bg-white px-2 text-sm"
    >
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-pressed={!sidebarCollapsed}
        aria-label={NL.toggleSidebar}
        title={`${NL.toggleSidebar} (Ctrl/Cmd+B)`}
        data-testid="toggle-sidebar"
        className="h-7 rounded px-1.5 text-slate-500 hover:bg-slate-100"
      >
        ▤
      </button>
      <nav aria-label="Kruimelpad" className="flex min-w-0 items-center gap-1 text-slate-500">
        <Link href="/dashboard" className="hover:text-lx-ink">
          {NL.breadcrumbProjects}
        </Link>
        <span aria-hidden>/</span>
        <span className="truncate font-medium text-lx-ink" data-testid="editor-project-name">
          {projectName}
        </span>
        <span aria-hidden>/</span>
        <span aria-current="page">{NL.breadcrumbTranslations}</span>
      </nav>
      <input
        ref={searchRef}
        type="search"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={NL.searchPlaceholder}
        aria-label={NL.searchLabel}
        data-testid="editor-v2-search"
        className="h-7 min-w-[8rem] max-w-xs flex-1 rounded border border-lx-line px-2 text-sm"
      />
      <div className="flex min-w-0 items-center gap-1 overflow-hidden" data-testid="progress-chips">
        {chips}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {viewButton}
        <div className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
            data-testid="editor-more"
            className="h-7 rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50"
          >
            {NL.more}
          </button>
          {moreOpen && (
            <ul
              role="menu"
              className="absolute right-0 top-8 z-40 w-56 rounded-md border border-lx-line bg-white py-1 shadow-lg"
            >
              {(Object.keys(NL.legacyViews) as LegacyView[]).map((v) => (
                <li key={v} role="none">
                  <Link
                    role="menuitem"
                    href={`/projects/${projectId}?view=${v}`}
                    className="block px-3 py-1.5 hover:bg-slate-50"
                    onClick={() => setMoreOpen(false)}
                  >
                    {NL.legacyViews[v]}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        {publishCounts && (
          <span
            data-testid="publish-counts"
            title={NL.publishCountsHint}
            className="whitespace-nowrap text-[11px] text-slate-500"
          >
            {NL.publishCounts(publishCounts.published, publishCounts.draft)}
          </span>
        )}
        <button
          type="button"
          onClick={onPublish}
          disabled={publishing}
          aria-busy={publishing}
          data-testid="editor-v2-publish"
          className="h-7 rounded bg-lx-accent px-3 font-medium text-white disabled:opacity-50"
        >
          {publishing ? NL.publishing : NL.publish}
        </button>
        <button
          type="button"
          onClick={onTogglePanel}
          aria-pressed={!panelCollapsed}
          aria-label={NL.togglePanel}
          title={`${NL.togglePanel} (Ctrl/Cmd+.)`}
          data-testid="toggle-panel"
          className="h-7 rounded px-1.5 text-slate-500 hover:bg-slate-100"
        >
          ▥
        </button>
      </div>
    </div>
  );
}
