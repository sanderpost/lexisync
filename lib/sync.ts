import prisma from '@/lib/prisma';
import { hasKeyMetadata, parseKeyMetadata, type KeyMetadata } from '@/lib/key-metadata';
import {
  ensureKey,
  writeTranslationValue,
  type ContentOrigin,
  type WriteActor,
} from '@/lib/revisions';

export type SyncEntry = {
  namespace: string;
  identifier: string;
  languageCode: string;
  value: string;
};

export async function applySyncBatch(
  projectId: string,
  entries: SyncEntry[],
  opts?: { origin?: ContentOrigin; actor?: WriteActor },
) {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new Error('Project not found');
  const referenceLng = project.referenceLng || 'en';
  const origin = opts?.origin || 'sync';

  let created = 0;
  let updated = 0;
  let revisions = 0;
  let staleMarked = 0;
  // SR-03: key ids touched by this batch (for optional release targeting).
  const keyIds = new Set<string>();

  // Register languages seen
  const langs = new Set(entries.map((e) => e.languageCode));
  for (const code of langs) {
    await prisma.projectLanguage.upsert({
      where: { projectId_code: { projectId, code } },
      create: {
        projectId,
        code,
        name: code,
        isSource: code === referenceLng,
      },
      update: {},
    });
  }

  for (const entry of entries) {
    const before = await prisma.key.findFirst({
      where: {
        identifier: entry.identifier,
        namespace: { projectId, name: entry.namespace },
      },
    });
    const { keyId } = await ensureKey(projectId, entry.namespace, entry.identifier);
    keyIds.add(keyId);
    if (!before) created += 1;

    const result = await writeTranslationValue({
      projectId,
      keyId,
      languageCode: entry.languageCode,
      value: entry.value,
      origin,
      actor: opts?.actor,
      referenceLng,
    });
    if (result.changed) {
      updated += 1;
      revisions += 1;
      staleMarked += result.staleMarked;
    }
  }

  return { created, updated, total: entries.length, revisions, staleMarked, keyIds: [...keyIds] };
}

/** Flatten nested JSON like { common: { hello: \"Hi\" } } into sync entries */
export function flattenLocaleJson(
  data: Record<string, unknown>,
  languageCode: string,
  namespacePrefix?: string,
): SyncEntry[] {
  const out: SyncEntry[] = [];

  for (const [key, val] of Object.entries(data)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const isNamespaceLevel = Object.values(val).every(
        (v) => typeof v === 'string' || typeof v === 'number',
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

export type SyncKeyMeta = { namespace: string; identifier: string; meta: KeyMetadata };

/**
 * Parse the optional `keyMeta` sync field (Editor v2 ED-7):
 *   { "<namespace>": { "<identifier>": { description?, maxLength?, tags? } } }
 */
export function parseSyncKeyMeta(raw: unknown): { entries: SyncKeyMeta[] } | { error: string } {
  if (raw === undefined || raw === null) return { entries: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'keyMeta must be an object' };
  const entries: SyncKeyMeta[] = [];
  for (const [namespace, keys] of Object.entries(raw as Record<string, unknown>)) {
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) {
      return { error: `keyMeta.${namespace} must be an object` };
    }
    for (const [identifier, metaRaw] of Object.entries(keys as Record<string, unknown>)) {
      const parsed = parseKeyMetadata(metaRaw);
      if (!parsed.ok) return { error: `keyMeta.${namespace}.${identifier}: ${parsed.error}` };
      if (hasKeyMetadata(parsed.value)) entries.push({ namespace, identifier, meta: parsed.value });
    }
  }
  return { entries };
}

/** Apply parsed sync key metadata to existing keys; unknown keys are skipped. */
export async function applySyncKeyMeta(projectId: string, entries: SyncKeyMeta[]) {
  let updated = 0;
  for (const e of entries) {
    const res = await prisma.key.updateMany({
      where: { identifier: e.identifier, namespace: { projectId, name: e.namespace } },
      data: e.meta,
    });
    updated += res.count;
  }
  return updated;
}
