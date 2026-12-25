'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { parseProjectPath } from '@/lib/editor-v2/project-routes';
import { ProjectTabBar } from '@/components/editor/project-tabs';

/**
 * UX-03: the shared project chrome (DashboardShell + project tab bar) lives in
 * app/projects/[projectId]/layout.tsx, so it stays mounted while switching tabs.
 * The Translations editor renders its top-bar actions into `slot` via a portal.
 */
export type ProjectChrome = {
  /** Element in the shared tab bar that receives the editor actions. */
  slot: HTMLElement | null;
};

export const ProjectChromeContext = createContext<ProjectChrome | null>(null);

/** Non-null when rendered inside the shared project layout. */
export function useProjectChrome(): ProjectChrome | null {
  return useContext(ProjectChromeContext);
}

export function ProjectLayoutChrome({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const pathname = usePathname() || '';
  const active = parseProjectPath(pathname)?.tab ?? null;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const value = useMemo<ProjectChrome>(() => ({ slot }), [slot]);
  return (
    <ProjectChromeContext.Provider value={value}>
      <div data-testid="project-layout-chrome" className="flex min-h-0 flex-col">
        <ProjectTabBar
          projectId={projectId}
          active={active}
          testId={active === 'translations' ? 'editor-topbar' : 'project-tab-header'}
          actions={<div ref={setSlot} data-project-tab-actions="" className="contents" />}
        />
        {children}
      </div>
    </ProjectChromeContext.Provider>
  );
}
