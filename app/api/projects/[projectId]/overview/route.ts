import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { resolveCaller } from '@/lib/authz';
import { loadProjectOverview } from '@/lib/project-overview';

/** GET /api/projects/[projectId]/overview — UX-01 project overview metrics. */
export async function GET(req: Request, context: { params: Promise<{ projectId: string }> }) {
  try {
    const caller = await resolveCaller(req, 'read');
    if ('error' in caller) return caller.error;
    const { projectId } = await context.params;

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: caller.organizationId },
      select: { id: true },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const overview = await loadProjectOverview(projectId);
    return NextResponse.json(overview);
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
