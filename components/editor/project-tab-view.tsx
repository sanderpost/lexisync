'use client';

import { CatalogEditor } from '@/components/catalog-editor';
import { ProjectIntelligencePanel } from '@/components/project-intelligence-panel';
import { ProjectQualityPanel } from '@/components/project-quality-panel';
import { catalogTabFor, type ProjectTab } from '@/lib/editor-v2/project-routes';
import { ProjectTabHeader } from './project-tabs';

/**
 * ED-22: a project section route (Editor v2). Quality and Intelligence use
 * their panels directly; Releases and CDN & audit reuse the release/stats
 * sections of the catalog editor without its v1 header and tab strip.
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
      ) : (
        <CatalogEditor projectId={projectId} initialTab={catalogTabFor(tab)} embedded />
      )}
    </div>
  );
}
