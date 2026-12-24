import { renderProjectTab } from '../project-tab-page';

/** UI-10: Content variants as their own project tab. */
export default async function ProjectVariantsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return renderProjectTab(projectId, 'variants');
}
