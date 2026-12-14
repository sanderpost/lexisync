import prisma from '@/lib/prisma';
import { presenceStoreKind } from '@/lib/replica-store';
import { createPresence, PRESENCE_TTL_MS, type PresenceEntry } from './live';

type MemoryPresence = ReturnType<typeof createPresence>;

/** ED-19: one presence store per server process (kept across dev reloads). */
const g = globalThis as unknown as { __lexisyncPresence?: MemoryPresence };
const memory = (g.__lexisyncPresence ??= createPresence());

/**
 * P1-07: presence shared through the `PresenceEntry` table
 * (PRESENCE_STORE=postgres), so users on different replicas see each other.
 */
export const postgresPresence = {
  async set(projectId: string, clientId: string, entry: PresenceEntry | null, now: number) {
    const where = { projectId_clientId: { projectId, clientId } };
    if (!entry) {
      await prisma.presenceEntry.deleteMany({ where: { projectId, clientId } });
      return;
    }
    const data = { userId: entry.userId, name: entry.name, keyId: entry.keyId, lang: entry.lang };
    await prisma.presenceEntry.upsert({
      where,
      create: { projectId, clientId, ...data, updatedAt: new Date(now) },
      update: { ...data, updatedAt: new Date(now) },
    });
  },
  async list(
    projectId: string,
    now: number,
    exceptUserId: string | null,
  ): Promise<PresenceEntry[]> {
    const cutoff = new Date(now - PRESENCE_TTL_MS);
    // Drop expired rows of every project now and then.
    void prisma.presenceEntry
      .deleteMany({ where: { updatedAt: { lt: new Date(now - 10 * PRESENCE_TTL_MS) } } })
      .catch(() => undefined);
    const rows = await prisma.presenceEntry.findMany({
      where: {
        projectId,
        updatedAt: { gte: cutoff },
        ...(exceptUserId ? { userId: { not: exceptUserId } } : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { clientId: 'asc' }],
      select: { userId: true, name: true, keyId: true, lang: true },
    });
    const seen = new Set<string>();
    const out: PresenceEntry[] = [];
    for (const r of rows) {
      const k = `${r.userId}|${r.keyId}|${r.lang}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
    return out;
  },
};

/**
 * Presence used by GET /api/catalog/changes. Memory by default; postgres when
 * PRESENCE_STORE=postgres. If the database call fails, this process's memory
 * store is used for that call.
 */
export const presence = {
  async set(projectId: string, clientId: string, entry: PresenceEntry | null, now: number) {
    if (presenceStoreKind() === 'postgres') {
      try {
        return await postgresPresence.set(projectId, clientId, entry, now);
      } catch (e) {
        console.error('[presence] postgres store failed', e instanceof Error ? e.message : e);
      }
    }
    memory.set(projectId, clientId, entry, now);
  },
  async list(
    projectId: string,
    now: number,
    exceptUserId: string | null,
  ): Promise<PresenceEntry[]> {
    if (presenceStoreKind() === 'postgres') {
      try {
        return await postgresPresence.list(projectId, now, exceptUserId);
      } catch (e) {
        console.error('[presence] postgres store failed', e instanceof Error ? e.message : e);
      }
    }
    return memory.list(projectId, now, exceptUserId);
  },
};
