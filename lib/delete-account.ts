import prisma from '@/lib/prisma';

/**
 * GDPR-style hard delete of a user and sole-owned org data.
 * - Cascades OAuth accounts + memberships
 * - Deletes organizations where the user is the only remaining member
 * - Login events keep row with userId nulled (schema onDelete SetNull)
 */
export async function hardDeleteUser(userId: string): Promise<{
  deletedUserId: string;
  deletedOrgIds: string[];
}> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    select: { organizationId: true },
  });

  const deletedOrgIds: string[] = [];

  await prisma.$transaction(async (tx) => {
    for (const m of memberships) {
      const others = await tx.membership.count({
        where: {
          organizationId: m.organizationId,
          userId: { not: userId },
        },
      });
      if (others === 0) {
        // Sole member → wipe org tree (projects cascade from schema)
        await tx.organization.delete({ where: { id: m.organizationId } });
        deletedOrgIds.push(m.organizationId);
      }
    }

    await tx.user.delete({ where: { id: userId } });
  });

  return { deletedUserId: userId, deletedOrgIds };
}

export function emailsMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
