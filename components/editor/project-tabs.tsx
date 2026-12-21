'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { PROJECT_TABS, projectTabHref, type ProjectTab } from '@/lib/editor-v2/project-routes';
import { useEditorT } from './use-editor-t';

/** ED-22: project sections as route tabs next to the breadcrumb. */
export function ProjectTabsNav({ projectId, active }: { projectId: string; active: ProjectTab }) {
  const t = useEditorT();
  return (
    <nav
      aria-label={t('projectTabsLabel')}
      data-testid="project-tabs"
      className="flex shrink-0 items-center"
    >
      <ul className="flex items-center gap-0.5">
        {PROJECT_TABS.map((tab, i) => (
          <li key={tab} className="flex items-center">
            {i > 0 && (
              <span aria-hidden className="px-0.5 text-slate-300 dark:text-slate-600">
                |
              </span>
            )}
            <Link
              href={projectTabHref(projectId, tab)}
              aria-current={tab === active ? 'page' : undefined}
              data-testid={`project-tab-link-${tab}`}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 ${
                tab === active
                  ? 'bg-lx-accent/10 font-medium text-lx-accent-ink dark:bg-sky-500/15'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-lx-ink dark:text-slate-300 dark:hover:bg-lx-surface-hover'
              }`}
            >
              {t(`projectTabs.${tab}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Breadcrumb "Projecten / <project> /" followed by the section tabs. */
export function ProjectBreadcrumbTabs({
  projectId,
  projectName,
  active,
}: {
  projectId: string;
  projectName: string;
  active: ProjectTab;
}) {
  const t = useEditorT();
  return (
    <div className="flex shrink-0 items-center gap-1 text-lx-ink-muted">
      <nav aria-label={t('breadcrumbLabel')} className="flex items-center gap-1">
        <Link href="/dashboard" className="hover:text-lx-ink">
          {t('breadcrumbProjects')}
        </Link>
        <span aria-hidden>/</span>
        <span
          className="max-w-[10rem] truncate font-medium text-lx-ink"
          data-testid="editor-project-name"
          title={projectName}
        >
          {projectName}
        </span>
        <span aria-hidden>/</span>
      </nav>
      <ProjectTabsNav projectId={projectId} active={active} />
    </div>
  );
}

/** Top row for the non-editor project sections. */
export function ProjectTabHeader({
  projectId,
  projectName,
  active,
  children,
}: {
  projectId: string;
  projectName: string;
  active: ProjectTab;
  children?: ReactNode;
}) {
  return (
    <div
      data-testid="project-tab-header"
      className="flex h-10 shrink-0 items-center gap-2 border-b border-lx-line bg-white px-2 text-sm dark:bg-lx-surface"
    >
      <ProjectBreadcrumbTabs projectId={projectId} projectName={projectName} active={active} />
      {children}
    </div>
  );
}
