import prisma from '@/lib/prisma';
import { publishProjectVersion } from '@/lib/catalog';

export type PublishActor = {
  userId?: string | null;
  userEmail?: string | null;
  userName?: string | null;
  source?: 'dashboard' | 'api' | 'cli';
};

/** Full-catalog publish + audit row (all languages/namespaces unless filtered). */
export async function publishWithAudit(
  projectId: string,
  version: string,
  actor: PublishActor = {},
  languages?: string[]
) {
  const result = await publishProjectVersion(projectId, version, languages);
  const event = await prisma.publishEvent.create({
    data: {
      projectId,
      version: result.version,
      userId: actor.userId || null,
      userEmail: actor.userEmail || null,
      userName: actor.userName || null,
      source: actor.source || 'dashboard',
      languages: result.languages,
      namespaces: result.namespaces,
      slices: result.slices,
    },
  });
  return { ...result, eventId: event.id, publishedAt: event.createdAt.toISOString() };
}

export async function listPublishEvents(projectId: string, limit = 50) {
  const rows = await prisma.publishEvent.findMany({
    where: { projectId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(limit, 200),
  });
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    userId: r.userId,
    userEmail: r.userEmail,
    userName: r.userName,
    source: r.source,
    languages: r.languages,
    namespaces: r.namespaces,
    slices: r.slices,
    createdAt: r.createdAt.toISOString(),
  }));
}
