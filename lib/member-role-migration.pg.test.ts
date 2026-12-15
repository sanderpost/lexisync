/**
 * P2-02: the member -> manager data migration, on a real Postgres (opt-in). Run with
 * LEXISYNC_PG_TEST_URL pointing at a throwaway, migrated database (the same URL must be in
 * POSTGRES_PRISMA_URL); skipped otherwise. It re-runs the migration SQL (idempotent) over
 * rows that still carry the legacy role.
 */
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('P2-02 member -> manager migration on Postgres', () => {
  const tag = 'p202m-' + Date.now();
  let cleanup: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await cleanup?.();
  });

  it('changes only the legacy role, keeps everything else, and is idempotent', async () => {
    const { default: prisma } = await import('@/lib/prisma');
    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    const users = await Promise.all(
      ['a', 'b', 'c', 'd'].map((n) => prisma.user.create({ data: { email: tag + n + '@x.nl' } })),
    );
    cleanup = async () => {
      await prisma.organization.delete({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
      await prisma.$disconnect();
    };
    const roles = ['member', 'owner', 'translator', 'member'];
    for (const [i, u] of users.entries()) {
      await prisma.membership.create({
        data: {
          userId: u.id,
          organizationId: org.id,
          role: roles[i],
          languages: roles[i] === 'translator' ? ['nl'] : [],
        },
      });
    }
    const inviteBase = { organizationId: org.id, expiresAt: new Date(Date.now() + 1e6) };
    await prisma.invitation.create({
      data: { ...inviteBase, email: tag + 'i1@x.nl', role: 'member', tokenHash: tag + '1' },
    });
    await prisma.invitation.create({
      data: { ...inviteBase, email: tag + 'i2@x.nl', role: 'viewer', tokenHash: tag + '2' },
    });

    const sql = readFileSync(
      'prisma/migrations/20261215120000_member_role_to_manager/migration.sql',
      'utf8',
    )
      .split('\n')
      .filter((l) => !l.startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let run = 0; run < 2; run++) for (const s of sql) await prisma.$executeRawUnsafe(s);

    const m = await prisma.membership.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(m.map((x) => x.role).sort()).toEqual(['manager', 'manager', 'owner', 'translator']);
    expect(m.find((x) => x.role === 'translator')!.languages).toEqual(['nl']);
    const inv = await prisma.invitation.findMany({ where: { organizationId: org.id } });
    expect(inv.map((x) => x.role).sort()).toEqual(['manager', 'viewer']);
    const other = await prisma.invitation.create({
      data: { ...inviteBase, email: tag + 'i3@x.nl', tokenHash: tag + '3' },
    });
    expect(other.role).toBe('manager'); // the new column default
  });
});
