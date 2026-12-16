import prisma from '@/lib/prisma';
import { approvedPublishValue, isPublishable } from '@/lib/editor-v2/publish';
import { renderFormatDownload, type NestedCatalog } from '@/lib/formats/exchange';
import { MAX_IMPORT_BYTES, writeZip } from '@/lib/formats/zip-safe';

/**
 * P2-04: the catalog for an export. "Only approved" uses the same helper as
 * publish: the revision named by approvedRevisionId. The source language is
 * the current value. A target with no approved revision is left out.
 */
export async function buildExportCatalog(input: {
  projectId: string;
  referenceLng: string;
  languages: readonly string[];
  namespaces: readonly string[];
  onlyApproved: boolean;
}): Promise<NestedCatalog> {
  const wantedLang = new Set(input.languages.map((code) => code.toLowerCase()));
  const wantedNs = new Set(input.namespaces);
  const namespaces = await prisma.namespace.findMany({
    where: {
      projectId: input.projectId,
      ...(wantedNs.size ? { name: { in: [...wantedNs] } } : {}),
    },
    orderBy: { name: 'asc' },
    select: {
      name: true,
      keys: {
        orderBy: { identifier: 'asc' },
        select: {
          identifier: true,
          translations: {
            select: {
              languageCode: true,
              value: true,
              contentStatus: true,
              approvedRevisionId: true,
            },
          },
        },
      },
    },
  });

  const approvedIds = input.onlyApproved
    ? [
        ...new Set(
          namespaces.flatMap((ns) =>
            ns.keys.flatMap((key) =>
              key.translations
                .map((translation) => translation.approvedRevisionId)
                .filter((id): id is string => !!id),
            ),
          ),
        ),
      ]
    : [];
  const approvedValues = new Map<string, string>();
  if (approvedIds.length) {
    const revisions = await prisma.translationRevision.findMany({
      where: { id: { in: approvedIds } },
      select: { id: true, value: true },
    });
    for (const revision of revisions) approvedValues.set(revision.id, revision.value);
  }

  const catalog: NestedCatalog = {};
  const reference = input.referenceLng.toLowerCase();
  for (const ns of namespaces) {
    for (const key of ns.keys) {
      for (const translation of key.translations) {
        const language = translation.languageCode;
        if (wantedLang.size && !wantedLang.has(language.toLowerCase())) continue;
        let value: string | null = null;
        if (input.onlyApproved && language.toLowerCase() !== reference) {
          value =
            approvedPublishValue(translation.approvedRevisionId, approvedValues)?.value ?? null;
        } else if (isPublishable(translation)) {
          value = translation.value;
        }
        if (value === null) continue;
        ((catalog[language] ??= {})[ns.name] ??= {})[key.identifier] = value;
      }
    }
  }
  return catalog;
}

export type ExportFile = {
  body: Uint8Array;
  contentType: string;
  filename: string;
};

/** Turn a catalog into one download. A body over 20 MB is refused. */
export function renderExport(input: {
  format: string;
  catalog: NestedCatalog;
  sourceLanguage?: string;
  zip: boolean;
}): { ok: true; file: ExportFile } | { ok: false; status: 400 | 413; error: string } {
  const files = filesFor(input.format, input.catalog, input.sourceLanguage);
  if ('error' in files) return { ok: false, status: 400, error: files.error };
  const total = files.reduce((sum, file) => sum + file.data.length, 0);
  if (total > MAX_IMPORT_BYTES) {
    return { ok: false, status: 413, error: 'The export is larger than 20 MB.' };
  }
  if (input.zip || files.length !== 1) {
    const zipped = writeZip(files);
    if (zipped.length > MAX_IMPORT_BYTES) {
      return { ok: false, status: 413, error: 'The export is larger than 20 MB.' };
    }
    return {
      ok: true,
      file: { body: zipped, contentType: 'application/zip', filename: 'catalog.zip' },
    };
  }
  return {
    ok: true,
    file: {
      body: files[0].data,
      contentType: files[0].contentType,
      filename: files[0].name,
    },
  };
}

function filesFor(
  format: string,
  catalog: NestedCatalog,
  sourceLanguage?: string,
): { name: string; data: Uint8Array; contentType: string }[] | { error: string } {
  if (format === 'nested' || format === 'flat') {
    const body =
      format === 'flat'
        ? Object.fromEntries(
            Object.entries(catalog).map(([language, namespaces]) => {
              const flat: Record<string, string> = {};
              for (const [namespace, keys] of Object.entries(namespaces)) {
                for (const [key, value] of Object.entries(keys))
                  flat[`${namespace}:${key}`] = value;
              }
              return [language, flat];
            }),
          )
        : catalog;
    return [
      {
        name: 'catalog.json',
        contentType: 'application/json',
        data: new TextEncoder().encode(`${JSON.stringify(body, null, 2)}\n`),
      },
    ];
  }
  const rendered = renderFormatDownload(format, catalog, { sourceLanguage });
  if ('error' in rendered) return { error: rendered.error };
  return rendered.files.map((file) => ({
    name: file.filename.split('/').pop() || 'catalog',
    contentType: file.contentType,
    data:
      file.encoding === 'base64'
        ? Buffer.from(file.content, 'base64')
        : new TextEncoder().encode(file.content),
  }));
}
