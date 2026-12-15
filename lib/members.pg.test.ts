/**
 * P2-01 invitations on a real Postgres (opt-in): the claim is atomic, a link works once,
 * removing a member revokes their API keys. Run with LEXISYNC_PG_TEST_URL pointing at a
 * throwaway, migrated database (the same URL must be in POSTGRES_PRISMA_URL); skipped otherwise.
 */
import { afterAll, describe, expect, it } from 'vitest';

const url = process.env.LEXISYNC_PG_TEST_URL;

describe.skipIf(!url)('P2-01 members on Postgres', () => {
  const tag = 'p201-' + Date.now();
  let cleanup: (() => Promise<void>) | null = null;
  afterAll(async () => {
    await cleanup?.();
  });

  it('invites, accepts once, registers a new account, protects the last owner, revokes keys', async () => {
    process.env.LOCAL_AUTH = 'true';
    const { default: prisma } = await import('@/lib/prisma');
    const m = await import('./members');
    const org = await prisma.organization.create({ data: { name: tag, slug: tag } });
    const owner = await prisma.user.create({ data: { email: tag + '-o@x.nl' } });
    const bob = await prisma.user.create({ data: { email: tag + '-b@x.nl' } });
    cleanup = async () => {
      await prisma.organization.delete({ where: { id: org.id } });
      await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
      await prisma.$disconnect();
    };
    await prisma.membership.create({
      data: { userId: owner.id, organizationId: org.id, role: 'owner' },
    });
    const actor = {
      userId: owner.id,
      email: owner.email,
      role: 'owner' as const,
      via: 'dashboard' as const,
    };
    const base = { organizationId: org.id, baseUrl: 'http://localhost:3000', actor };

    // existing account accepts; the link works once, also under concurrency
    const inv = await m.inviteMember({ ...base, email: bob.email, role: 'admin' });
    expect(inv.ok).toBe(true);
    const token = new URL((inv as { url: string }).url).searchParams.get('token')!;
    const results = await Promise.all([
      m.acceptInvitation({ token, userId: bob.id }),
      m.acceptInvitation({ token, userId: bob.id }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.membership.count({ where: { organizationId: org.id } })).toBe(2);
    expect(await m.inviteMember({ ...base, email: bob.email, role: 'member' })).toMatchObject({
      error: 'already_member',
    });

    // new local account from a link; the same link cannot be used again
    const inv2 = await m.inviteMember({
      ...base,
      email: tag + '-n@x.nl',
      role: 'translator',
      languages: ['nl', 'de'],
    });
    const token2 = new URL((inv2 as { url: string }).url).searchParams.get('token')!;
    const reg = await m.registerWithInvitation({
      token: token2,
      name: 'Nina',
      password: 'correct horse battery',
    });
    expect(reg.ok).toBe(true);
    expect(
      await m.registerWithInvitation({ token: token2, password: 'correct horse battery' }),
    ).toMatchObject({
      error: 'invalid_token',
    });
    const nina = await prisma.membership.findFirst({
      where: { organizationId: org.id, user: { email: tag + '-n@x.nl' } },
    });
    expect(nina?.role).toBe('translator');
    expect(nina?.languages).toEqual(['nl', 'de']);
    const listed = await m.listMembers(org.id);
    expect(listed.members).toHaveLength(3);
    expect(listed.invitations).toHaveLength(0);

    // a re-invite replaces the open one
    await m.inviteMember({ ...base, email: tag + '-z@x.nl', role: 'member' });
    await m.inviteMember({ ...base, email: tag + '-z@x.nl', role: 'admin' });
    expect((await m.listMembers(org.id)).invitations).toHaveLength(1);

    // last owner
    expect(
      await m.changeMemberRole({ organizationId: org.id, userId: owner.id, role: 'member', actor }),
    ).toMatchObject({ error: 'last_owner' });
    expect(await m.removeMember({ organizationId: org.id, userId: owner.id, actor })).toMatchObject(
      { error: 'last_owner' },
    );

    // removing a member revokes the keys they created
    await prisma.apiCredential.create({
      data: {
        organizationId: org.id,
        name: 'k',
        key: tag + '-key',
        scopes: ['read'],
        createdById: bob.id,
      },
    });
    await prisma.apiCredential.create({
      data: { organizationId: org.id, name: 'legacy', key: tag + '-key2', scopes: ['read'] },
    });
    const removed = await m.removeMember({ organizationId: org.id, userId: bob.id, actor });
    expect(removed).toEqual({ ok: true, revokedKeys: 1 });
    const keys = await prisma.apiCredential.findMany({
      where: { organizationId: org.id },
      orderBy: { name: 'asc' },
    });
    expect(keys.map((k) => [k.name, Boolean(k.revokedAt)])).toEqual([
      ['k', true],
      ['legacy', false],
    ]);
    expect(
      await prisma.membership.count({ where: { organizationId: org.id, userId: bob.id } }),
    ).toBe(0);
  });
});
