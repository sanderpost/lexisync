import { NextResponse } from 'next/server';
import { requireSessionAccess } from '@/lib/authz';
import { readUploadBody } from '@/lib/formats/detect';
import { MAX_BACKUP_BYTES } from '@/lib/project-backup/format';
import { restoreProjectBackup } from '@/lib/project-backup/restore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * P2-13: restore a project backup zip (the raw zip as the body) as a NEW project in the
 * organization of the session. Needs project.manage there, the same right as creating a project.
 * Nothing existing is overwritten. ?name= gives the new project another name.
 * proxy.ts does not run for this path, so the body is not cut at the proxy buffer limit;
 * the 100 MB cap is enforced here while reading.
 */
export async function POST(req: Request) {
  const auth = await requireSessionAccess('project.manage');
  if ('error' in auth) return auth.error;
  const bytes = await readUploadBody(req, MAX_BACKUP_BYTES);
  if (!bytes) {
    return NextResponse.json(
      { error: 'The backup is larger than 100 MB.', code: 'too_large' },
      { status: 413 },
    );
  }
  const result = await restoreProjectBackup({
    organizationId: auth.organizationId,
    bytes,
    actor: { userId: auth.userId, email: auth.session.email || null },
    name: new URL(req.url).searchParams.get('name'),
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
  }
  return NextResponse.json(result, { status: 201 });
}
