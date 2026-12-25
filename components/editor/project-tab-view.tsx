'use client';

import { ProjectCdnPanel } from '@/components/project-cdn-panel';
import { ProjectIntelligencePanel } from '@/components/project-intelligence-panel';
import { ProjectQualityPanel } from '@/components/project-quality-panel';
import { ProjectReleasesPanel } from '@/components/project-releases-panel';
import { ProjectVariantsWorkspace } from '@/components/project-variants-workspace';
import { type ProjectTab } from '@/lib/editor-v2/project-routes';
import { ProjectTabHeader } from './project-tabs';

/**
 * ED-22 / NAV-03: a project section route (Quality, Intelligence, Releases, CDN & audit).
 */
export function ProjectTabView({
  projectId,
  projectName,
  tab,
  languages,
}: {
  projectId: string;
  projectName: string;
  tab: Exclude<ProjectTab, 'overview' | 'translations' | 'settings'>;
  languages: string[];
}) {
  return (
    <div data-testid={`project-section-${tab}`} className="flex min-h-0 flex-col">
      <ProjectTabHeader projectId={projectId} projectName={projectName} active={tab} />
      <div className="p-4 sm:p-6">
        {tab === 'quality' ? (
          <ProjectQualityPanel projectId={projectId} languages={languages} />
        ) : tab === 'intelligence' ? (
          <ProjectIntelligencePanel projectId={projectId} languages={languages} />
        ) : tab === 'releases' ? (
          <ProjectReleasesPanel projectId={projectId} />
        ) : tab === 'variants' ? (
          <ProjectVariantsWorkspace projectId={projectId} />
        ) : (
          <ProjectCdnPanel projectId={projectId} />
        )}
      </div>
    </div>
  );
}
