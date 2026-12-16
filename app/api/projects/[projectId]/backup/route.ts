import { NextResponse } from 'next/server';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { writeAuditLog } from '@/lib/audit-log';
import { buildProjectBackup } from '@/lib/project-backup/export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ projectId: string }> };

/**
 * P2-13: download the whole project as a backup zip (lib/project-backup/format.ts).
 * Needs project.manage: the archive holds every draft, settings and screenshots. No secrets.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'project.manage');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const result = await buildProjectBackup(auth.organizationId, projectId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  await writeAuditLog({
    action: 'project.backup.export',
    actorUserId: auth.actor.userId,
    actorEmail: auth.actor.email,
    meta: {
      projectId,
      schemaVersion: result.manifest.schemaVersion,
      counts: result.manifest.counts,
    },
  });
  const body = Buffer.from(result.bytes);
  return new NextResponse(body, {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${result.filename}"`,
      'content-length': String(body.length),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
