import { renderProjectTab } from '../project-tab-page';

export default async function ProjectQualityPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return renderProjectTab(projectId, 'quality');
}
