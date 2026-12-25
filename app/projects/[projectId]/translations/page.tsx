import { EditorShell } from '@/components/editor/editor-shell';
import { loadProjectPage } from '../load-project';

export default async function ProjectTranslationsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const ctx = await loadProjectPage(projectId, `/projects/${projectId}/translations`);
  return <EditorShell projectId={ctx.project.id} userId={ctx.userId} access={ctx.access} />;
}
