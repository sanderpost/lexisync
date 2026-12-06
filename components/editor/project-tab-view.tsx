'use client';

import { ProjectCdnPanel } from '@/components/project-cdn-panel';
import { ProjectIntelligencePanel } from '@/components/project-intelligence-panel';
import { ProjectQualityPanel } from '@/components/project-quality-panel';
import { ProjectReleasesPanel } from '@/components/project-releases-panel';
import { type ProjectTab } from '@/lib/editor-v2/project-routes';
import { ProjectTabHeader } from './project-tabs';

/**
 * ED-22: a project section route (Editor v2). Each section renders its own
 * standalone panel; the v1 catalog editor uses the same panels for its tabs.
 */
export function ProjectTabView({
  projectId,
  projectName,
  tab,
  languages,
}: {
  projectId: string;
  projectName: string;
  tab: Exclude<ProjectTab, 'translations'>;
  languages: string[];
}) {
  return (
    <div data-testid={`project-section-${tab}`} className="flex min-h-0 flex-col">
      <ProjectTabHeader projectId={projectId} projectName={projectName} active={tab} />
      {tab === 'quality' || tab === 'intelligence' ? (
        <div className="p-4 sm:p-6">
          {tab === 'quality' ? (
            <ProjectQualityPanel projectId={projectId} languages={languages} />
          ) : (
            <ProjectIntelligencePanel projectId={projectId} languages={languages} />
          )}
        </div>
      ) : tab === 'releases' ? (
        <ProjectReleasesPanel projectId={projectId} />
      ) : (
        <ProjectCdnPanel projectId={projectId} />
      )}
    </div>
  );
}
