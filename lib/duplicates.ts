/**
 * ED-12 server helper: duplicate source groups of a project, computed per
 * request from the reference-language values (no stored hash, no migration).
 */
import prisma from '@/lib/prisma';
import { duplicateGroups } from '@/lib/editor-v2/duplicates';

export async function loadDuplicateGroups(projectId: string, referenceLng: string) {
  const rows = await prisma.translation.findMany({
    where: { languageCode: referenceLng, key: { namespace: { projectId } } },
    select: { keyId: true, value: true },
  });
  return duplicateGroups(rows);
}
