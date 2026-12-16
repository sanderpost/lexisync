import type { Prisma } from '@/generated/prisma/client';
import { auditLogData } from '@/lib/audit-log';
import { parseTmx, serializeTmx, type TmxUnit } from '@/lib/formats/tmx';
import type { FormatWarning } from '@/lib/formats/types';
import prisma from '@/lib/prisma';
import {
  planTmImport,
  type ConflictChoice,
  type TmCounts,
  type TmPlan,
  type TmWrite,
} from './tm-plan';

export type TmActor = { userId: string | null; email: string | null };

export type TmExchangeResult = {
  mode: 'preview' | 'import';
  conflict: ConflictChoice;
  counts: TmCounts;
  unmappedLanguages: string[];
  warnings: FormatWarning[];
  samples: TmPlan['samples'];
  created?: number;
  updated?: number;
};

const WRITE_CHUNK = 500;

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

export async function exchangeTm(input: {
  organizationId: string;
  projectId: string;
  content: string;
  mode: 'preview' | 'import';
  conflict: ConflictChoice;
  actor: TmActor;
  via: 'dashboard' | 'api';
  credentialId?: string | null;
}): Promise<TmExchangeResult | null> {
  const languages = await languageContext(input.organizationId, input.projectId);
  if (!languages) return null;
  const parsed = parseTmx(input.content);
  const existing = await prisma.translationMemoryEntry.findMany({
    where: { organizationId: input.organizationId, projectId: input.projectId },
    select: {
      id: true,
      sourceLanguage: true,
      targetLanguage: true,
      sourceHash: true,
      targetText: true,
    },
  });
  const plan = planTmImport({
    units: parsed.units,
    projectLanguages: languages.codes,
    existing,
    conflict: input.conflict,
  });
  const warnings = [...parsed.warnings, ...plan.warnings];
  const body: TmExchangeResult = {
    mode: input.mode,
    conflict: input.conflict,
    counts: plan.counts,
    unmappedLanguages: plan.unmappedLanguages,
    warnings,
    samples: plan.samples,
  };
  if (input.mode === 'preview') return body;

  await prisma.$transaction(
    async (tx) => {
      for (const group of chunk(plan.creates, WRITE_CHUNK)) {
        await tx.translationMemoryEntry.createMany({
          data: group.map((row) => createData(input, row)),
        });
      }
      for (const row of plan.updates) {
        await tx.translationMemoryEntry.update({
          where: { id: row.id },
          data: {
            sourceText: row.sourceText,
            sourceNormalized: row.sourceNormalized,
            targetText: row.targetText,
            targetHash: row.targetHash,
            approvedRevisionId: null,
          },
        });
      }
      await tx.auditLog.create({
        data: auditLogData({
          action: 'tm.import',
          actorUserId: input.actor.userId,
          actorEmail: input.actor.email,
          targetName: input.projectId,
          meta: {
            projectId: input.projectId,
            format: 'tmx',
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

function createData(
  input: { organizationId: string; projectId: string },
  row: TmWrite,
): Prisma.TranslationMemoryEntryCreateManyInput {
  return {
    organizationId: input.organizationId,
    projectId: input.projectId,
    sourceLanguage: row.sourceLanguage,
    targetLanguage: row.targetLanguage,
    sourceText: row.sourceText,
    sourceNormalized: row.sourceNormalized,
    sourceHash: row.sourceHash,
    targetText: row.targetText,
    targetHash: row.targetHash,
    confidence: 'exact',
    hitCount: 0,
  };
}

export async function exportProjectTmx(
  organizationId: string,
  projectId: string,
): Promise<{ xml: string; warnings: FormatWarning[] } | null> {
  const languages = await languageContext(organizationId, projectId);
  if (!languages) return null;
  const rows = await prisma.translationMemoryEntry.findMany({
    where: { organizationId, projectId },
    orderBy: [{ sourceLanguage: 'asc' }, { targetLanguage: 'asc' }, { id: 'asc' }],
    select: { sourceLanguage: true, targetLanguage: true, sourceText: true, targetText: true },
  });
  const units: TmxUnit[] = rows.map((row) => ({
    sourceLanguage: row.sourceLanguage,
    targetLanguage: row.targetLanguage,
    sourceText: row.sourceText,
    targetText: row.targetText,
  }));
  const serialized = serializeTmx(units, { sourceLanguage: languages.source });
  return { xml: serialized.output, warnings: serialized.warnings };
}
