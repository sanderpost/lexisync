'use client';

import type { ReactNode } from 'react';
import { useEditorT } from './use-editor-t';
import { withChord } from '@/lib/editor-v2/i18n/format';
import { publishCountsText } from '@/lib/editor-v2/i18n/format';
import { ProjectTabBar } from './project-tabs';

/**
 * Compact Editor v2 top bar (ED-1 / NAV-03): full-width project tabs with responsive
 * More/Meer overflow, language progress chips, View popover, and Publish controls.
 */
export function EditorTopBar({
  projectId,
  chips,
  variantSwitcher,
  viewButton,
  onAddKey,
  onPublish,
  publishing,
  publishCounts,
  panelCollapsed,
  onTogglePanel,
}: {
  projectId: string;
  projectName?: string;
  chips?: ReactNode;
  variantSwitcher?: ReactNode;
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
    <ProjectTabBar
      projectId={projectId}
      active="translations"
      testId="editor-topbar"
      actions={
        <>
          <div
            className="hidden min-w-0 shrink items-center gap-1 overflow-hidden lg:flex"
            data-testid="progress-chips"
          >
            {chips}
          </div>
          <div
            data-testid="editor-topbar-actions"
            className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap"
          >
            {onAddKey && (
              <button
                type="button"
                onClick={onAddKey}
                aria-haspopup="dialog"
                title={withChord(t('addKey'), 'Alt+N')}
                aria-keyshortcuts="Alt+N"
                data-testid="editor-add-key"
                className="h-7 shrink-0 whitespace-nowrap rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
              >
                + {t('addKey')}
              </button>
            )}
            {variantSwitcher}
            {viewButton}
            {publishCounts && (
              <span
                data-testid="publish-counts"
                title={t('publishCountsHint')}
                className="hidden whitespace-nowrap 2xl:inline text-[11px] text-lx-ink-muted"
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
              title={
                publishCounts
                  ? publishCountsText(t, publishCounts.published, publishCounts.draft)
                  : undefined
              }
              className="h-7 shrink-0 whitespace-nowrap rounded bg-lx-accent px-3 font-medium text-white disabled:opacity-50"
            >
              {publishing ? t('publishing') : t('publish')}
            </button>
            <button
              type="button"
              onClick={() => onPublish(true)}
              disabled={publishing}
              title={t('publishOnlyApprovedHint')}
              data-testid="editor-v2-publish-approved"
              className="h-7 shrink-0 whitespace-nowrap rounded border border-lx-line px-2 text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover disabled:opacity-50"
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
              className="h-7 shrink-0 whitespace-nowrap rounded px-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-lx-surface-hover"
            >
              ▥
            </button>
          </div>
        </>
      }
    />
  );
}
