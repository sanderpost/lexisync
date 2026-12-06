'use client';

import type { ReactNode } from 'react';
import { NL } from './copy-nl';
import { ProjectBreadcrumbTabs } from './project-tabs';

/**
 * Compact Editor v2 top bar (ED-1): breadcrumb + project route tabs (ED-22),
 * language progress chips (search lives in the sidebar, ED-23), Weergave (ED-5) and publish.
 */
export function EditorTopBar({
  projectId,
  projectName,
  chips,
  viewButton,
  onAddKey,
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
  chips?: ReactNode;
  viewButton?: ReactNode;
  /** ED-21: open the Add key dialog (Alt+N). */
  onAddKey?: () => void;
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
      <div className="flex min-w-0 items-center gap-1 overflow-hidden" data-testid="progress-chips">
        {chips}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {onAddKey && (
          <button
            type="button"
            onClick={onAddKey}
            aria-haspopup="dialog"
            title={`${NL.addKey} (Alt+N)`}
            aria-keyshortcuts="Alt+N"
            data-testid="editor-add-key"
            className="h-7 rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50"
          >
            + {NL.addKey}
          </button>
        )}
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
