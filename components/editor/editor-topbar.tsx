'use client';

import type { ReactNode } from 'react';
import { useEditorT } from './use-editor-t';
import { withChord } from '@/lib/editor-v2/i18n/format';
import { publishCountsText } from '@/lib/editor-v2/i18n/format';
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
  panelCollapsed,
  onTogglePanel,
}: {
  projectId: string;
  projectName: string;
  chips?: ReactNode;
  viewButton?: ReactNode;
  /** ED-21: open the Add key dialog (Alt+N). */
  onAddKey?: () => void;
  onPublish: (onlyApproved?: boolean) => void;
  publishing: boolean;
  /** ED-P1: published vs draft values (drafts are not published). */
  publishCounts?: { published: number; draft: number } | null;
  panelCollapsed: boolean;
  onTogglePanel: () => void;
}) {
  const t = useEditorT();
  return (
    <div
      data-testid="editor-topbar"
      className="flex h-10 shrink-0 items-center gap-2 border-b border-lx-line bg-white px-2 text-sm dark:bg-lx-surface"
    >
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
            title={withChord(t('addKey'), 'Alt+N')}
            aria-keyshortcuts="Alt+N"
            data-testid="editor-add-key"
            className="h-7 rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
          >
            + {t('addKey')}
          </button>
        )}
        {viewButton}
        {publishCounts && (
          <span
            data-testid="publish-counts"
            title={t('publishCountsHint')}
            className="whitespace-nowrap text-[11px] text-lx-ink-muted"
          >
            {publishCountsText(t, publishCounts.published, publishCounts.draft)}
          </span>
        )}
        <button
          type="button"
          onClick={() => onPublish(false)}
          disabled={publishing}
          aria-busy={publishing}
          data-testid="editor-v2-publish"
          className="h-7 rounded bg-lx-accent px-3 font-medium text-white disabled:opacity-50"
        >
          {publishing ? t('publishing') : t('publish')}
        </button>
        <button
          type="button"
          onClick={() => onPublish(true)}
          disabled={publishing}
          title={t('publishOnlyApprovedHint')}
          data-testid="editor-v2-publish-approved"
          className="h-7 rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover disabled:opacity-50"
        >
          {t('publishOnlyApproved')}
        </button>
        <button
          type="button"
          onClick={onTogglePanel}
          aria-pressed={!panelCollapsed}
          aria-label={t('togglePanel')}
          title={withChord(t('togglePanel'), 'Ctrl/Cmd+.')}
          data-testid="toggle-panel"
          className="h-7 rounded px-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-lx-surface-hover"
        >
          ▥
        </button>
      </div>
    </div>
  );
}
