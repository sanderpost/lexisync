import { auditLogData } from '@/lib/audit-log';
import {
  parseGlossaryCsv,
  serializeGlossaryCsv,
  type GlossaryFileTerm,
  type GlossaryKind,
} from '@/lib/formats/glossary-csv';
import { parseGlossaryTbx, serializeGlossaryTbx } from '@/lib/formats/glossary-tbx';
import { FormatParseError, type FormatWarning } from '@/lib/formats/types';
import prisma from '@/lib/prisma';
import {
  planGlossaryImport,
  type ConflictChoice,
  type GlossaryCounts,
  type GlossaryPlan,
} from './glossary-plan';
import type { TmActor } from './tm-service';

export type GlossaryFormat = 'csv' | 'tbx';

export type GlossaryExchangeResult = {
  format: GlossaryFormat;
  mode: 'preview' | 'import';
  conflict: ConflictChoice;
  counts: GlossaryCounts;
  unmappedLanguages: string[];
  warnings: FormatWarning[];
  samples: GlossaryPlan['samples'];
  created?: number;
  updated?: number;
};

const WRITE_CHUNK = 500;

export function parseGlossaryFormat(raw: string | null | undefined): GlossaryFormat | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return null;
  if (v === 'csv' || v === 'tbx') return v;
  return null;
}

/** Picks csv or tbx from the content when the caller does not say. */
export function detectGlossaryFormat(content: string): GlossaryFormat {
  return content
    .replace(/^\uFEFF/, '')
    .trimStart()
    .startsWith('<')
    ? 'tbx'
    : 'csv';
}

async function languageContext(
  organizationId: string,
  projectId: string,
): Promise<{ codes: string[]; source: string } | null> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    select: { sourceLanguage: true, referenceLng: true },
  });
  if (!project) return null;
  const rows = await prisma.projectLanguage.findMany({
    where: { projectId },
    select: { code: true },
    orderBy: { code: 'asc' },
  });
  const source = (project.sourceLanguage || project.referenceLng || 'en').trim() || 'en';
  const codes = rows.map((row) => row.code);
  if (!codes.some((code) => code.toLowerCase() === source.toLowerCase())) codes.unshift(source);
  return { codes, source };
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function asKind(kind: string): GlossaryKind {
  return kind === 'required' || kind === 'forbidden' ? kind : 'preferred';
}

export async function exchangeGlossary(input: {
  organizationId: string;
  projectId: string;
  content: string;
  format: GlossaryFormat;
  mode: 'preview' | 'import';
  conflict: ConflictChoice;
  actor: TmActor;
  via: 'dashboard' | 'api';
  credentialId?: string | null;
}): Promise<GlossaryExchangeResult | null> {
  const languages = await languageContext(input.organizationId, input.projectId);
  if (!languages) return null;
  const parsed =
    input.format === 'tbx'
      ? parseGlossaryTbx(input.content, { sourceLanguage: languages.source })
      : parseGlossaryCsv(input.content);
  const existing = await prisma.glossaryTerm.findMany({
    where: { projectId: input.projectId },
    select: {
      id: true,
      sourceTerm: true,
      languageCode: true,
      targetTerm: true,
      kind: true,
      caseSensitive: true,
      notes: true,
      enabled: true,
    },
  });
  const plan = planGlossaryImport({
    terms: parsed.terms,
    projectLanguages: languages.codes,
    sourceLanguage: languages.source,
    existing,
    conflict: input.conflict,
  });
  const body: GlossaryExchangeResult = {
    format: input.format,
    mode: input.mode,
    conflict: input.conflict,
    counts: plan.counts,
    unmappedLanguages: plan.unmappedLanguages,
    warnings: [...parsed.warnings, ...plan.warnings],
    samples: plan.samples,
  };
  if (input.mode === 'preview') return body;

  await prisma.$transaction(
    async (tx) => {
      for (const group of chunk(plan.creates, WRITE_CHUNK)) {
        await tx.glossaryTerm.createMany({
          data: group.map((row) => ({ projectId: input.projectId, ...row })),
        });
      }
      for (const row of plan.updates) {
        const { id, ...data } = row;
        await tx.glossaryTerm.update({ where: { id }, data });
      }
      await tx.auditLog.create({
        data: auditLogData({
          action: 'glossary.import',
          actorUserId: input.actor.userId,
          actorEmail: input.actor.email,
          targetName: input.projectId,
          meta: {
            projectId: input.projectId,
            format: input.format,
            via: input.via,
            conflict: input.conflict,
            created: plan.creates.length,
            updated: plan.updates.length,
            counts: plan.counts,
            unmappedLanguages: plan.unmappedLanguages,
            credentialId: input.credentialId ?? null,
          },
        }),
      });
    },
    { timeout: 60_000 },
  );
  return { ...body, mode: 'import', created: plan.creates.length, updated: plan.updates.length };
}

export async function exportProjectGlossary(
  organizationId: string,
  projectId: string,
  format: GlossaryFormat,
): Promise<{ body: string; contentType: string; filename: string } | null> {
  const languages = await languageContext(organizationId, projectId);
  if (!languages) return null;
  const rows = await prisma.glossaryTerm.findMany({
    where: { projectId },
    orderBy: [{ sourceTerm: 'asc' }, { languageCode: 'asc' }, { id: 'asc' }],
  });
  const terms: GlossaryFileTerm[] = rows.map((row) => ({
    sourceTerm: row.sourceTerm,
    languageCode: row.languageCode ?? '',
    targetTerm: row.targetTerm ?? '',
    kind: asKind(row.kind),
    caseSensitive: row.caseSensitive,
    notes: row.notes ?? '',
    enabled: row.enabled,
  }));
  if (format === 'tbx') {
    return {
      body: serializeGlossaryTbx(terms, { sourceLanguage: languages.source }),
      contentType: 'application/xml; charset=utf-8',
      filename: 'glossary.tbx',
    };
  }
  return {
    body: serializeGlossaryCsv(terms),
    contentType: 'text/csv; charset=utf-8',
    filename: 'glossary.csv',
  };
}

export { FormatParseError };
