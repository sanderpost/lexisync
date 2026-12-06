'use client';

import type { ReactNode } from 'react';
import { NL } from './copy-nl';
import { ProjectBreadcrumbTabs } from './project-tabs';

/**
 * Compact Editor v2 top bar (ED-1): breadcrumb + project route tabs (ED-22),
 * search, language progress chips, Weergave (ED-5) and publish.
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
      <ProjectBreadcrumbTabs
        projectId={projectId}
        projectName={projectName}
        active="translations"
      />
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
