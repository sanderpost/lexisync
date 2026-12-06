import { renderProjectTab } from '../project-tab-page';

/** ED-22: project section route. */
export default async function ProjectCdnPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return renderProjectTab(projectId, 'cdn');
}
