import prisma from '@/lib/prisma';

/** UTC calendar day as Date at 00:00. */
export function utcDay(d = new Date()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Best-effort increment; safe to await on CDN path. */
export async function recordCdnHit(projectId: string, version: string, variantSlug = '') {
  const day = utcDay();
  const slug = variantSlug || '';
  await prisma.cdnDownloadDaily.upsert({
    where: {
      projectId_version_variantSlug_day: { projectId, version, variantSlug: slug, day },
    },
    create: { projectId, version, variantSlug: slug, day, hits: 1 },
    update: { hits: { increment: 1 } },
  });
}

export async function getCdnStats(projectId: string, days = 30) {
  const since = utcDay();
  since.setUTCDate(since.getUTCDate() - Math.max(1, days - 1));

  const rows = await prisma.cdnDownloadDaily.findMany({
    where: { projectId, day: { gte: since } },
    orderBy: [{ day: 'desc' }, { version: 'asc' }],
  });

  const byVersion = new Map<
    string,
    { version: string; hits: number; days: { day: string; hits: number }[] }
  >();
  let total = 0;
  for (const r of rows) {
    total += r.hits;
    let v = byVersion.get(r.version);
    if (!v) {
      v = { version: r.version, hits: 0, days: [] };
      byVersion.set(r.version, v);
    }
    v.hits += r.hits;
    v.days.push({ day: r.day.toISOString().slice(0, 10), hits: r.hits });
  }

  return {
    days,
    totalHits: total,
    versions: [...byVersion.values()].sort((a, b) => b.hits - a.hits),
  };
}
