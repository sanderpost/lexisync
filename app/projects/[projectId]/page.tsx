import { redirect } from 'next/navigation';
import { DashboardShell } from '@/components/dashboard-shell';
import { CatalogEditor } from '@/components/catalog-editor';
import { EditorShell } from '@/components/editor/editor-shell';
import { legacyTabRedirect } from '@/lib/editor-v2/project-routes';
import { editorV2Enabled, loadProjectPage } from './load-project';

export default async function ProjectCatalogPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const v2 = editorV2Enabled();
  // ED-22: old ?view= / ?tab= URLs move to the project section routes.
  if (v2) {
    const target = legacyTabRedirect(projectId, (await searchParams) ?? {});
    if (target) redirect(target);
  }
  const ctx = await loadProjectPage(projectId, `/projects/${projectId}`);
  return (
    <DashboardShell {...ctx.shell}>
      {v2 ? (
        <EditorShell projectId={ctx.project.id} userId={ctx.userId} />
      ) : (
        <CatalogEditor projectId={ctx.project.id} />
      )}
    </DashboardShell>
  );
}
