import prisma from '@/lib/prisma';

export type SyncEntry = {
  namespace: string;
  identifier: string;
  languageCode: string;
  value: string;
};

export async function applySyncBatch(projectId: string, entries: SyncEntry[]) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error('Project not found');

  let created = 0;
  let updated = 0;

  for (const entry of entries) {
    let ns = await prisma.namespace.findFirst({
      where: { projectId, name: entry.namespace },
    });
    if (!ns) {
      ns = await prisma.namespace.create({
        data: { name: entry.namespace, projectId },
      });
    }

    let key = await prisma.key.findFirst({
      where: { namespaceId: ns.id, identifier: entry.identifier },
    });
    if (!key) {
      key = await prisma.key.create({
        data: { identifier: entry.identifier, namespaceId: ns.id },
      });
      created += 1;
    }

    const existing = await prisma.translation.findUnique({
      where: {
        keyId_languageCode: {
          keyId: key.id,
          languageCode: entry.languageCode,
        },
      },
    });

    await prisma.translation.upsert({
      where: {
        keyId_languageCode: {
          keyId: key.id,
          languageCode: entry.languageCode,
        },
      },
      update: { value: entry.value },
      create: {
        keyId: key.id,
        languageCode: entry.languageCode,
        value: entry.value,
        isReference: entry.languageCode === 'en',
      },
    });
    if (existing) updated += 1;
  }

  return { created, updated, total: entries.length };
}

/** Flatten nested JSON like { common: { hello: "Hi" } } into sync entries */
export function flattenLocaleJson(
  data: Record<string, unknown>,
  languageCode: string,
  namespacePrefix?: string
): SyncEntry[] {
  const out: SyncEntry[] = [];

  for (const [key, val] of Object.entries(data)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const isNamespaceLevel = Object.values(val).every(
        (v) => typeof v === 'string' || typeof v === 'number'
      );
      if (isNamespaceLevel) {
        for (const [identifier, v] of Object.entries(val as Record<string, string>)) {
          out.push({
            namespace: namespacePrefix || key,
            identifier,
            languageCode,
            value: String(v),
          });
        }
      } else {
        out.push(...flattenLocaleJson(val as Record<string, unknown>, languageCode, key));
      }
    } else if (typeof val === 'string' || typeof val === 'number') {
      out.push({
        namespace: namespacePrefix || 'default',
        identifier: key,
        languageCode,
        value: String(val),
      });
    }
  }

  return out;
}