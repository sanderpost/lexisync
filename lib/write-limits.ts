import { PLANS, type PlanId, utf8Bytes, countWords, isUnlimited } from '@/lib/plans';
import {
  assertBatchValueSizes,
  assertWithinLimits,
  countOrgKeys,
  sumOrgSourceWords,
} from '@/lib/subscription';
import prisma from '@/lib/prisma';

export type WriteLimitError = { status: number; code: string; message: string };

/**
 * Call before bulk upserts. `newKeyCount` = how many NEW keys this request may create.
 * `values` = translation strings being written (for size + storage).
 * `sourceValues` = optional source-language strings for word quota.
 */
export async function checkWriteBudget(opts: {
  orgId: string;
  planId: string;
  newKeyCount: number;
  values: string[];
  /** Extra source-language word delta (for new/changed source strings) */
  addedSourceWords?: number;
}): Promise<WriteLimitError | null> {
  const planId = (opts.planId as PlanId) || 'free';
  const plan = PLANS[planId] ?? PLANS.free;

  const sizeErr = assertBatchValueSizes(opts.values, planId);
  if (sizeErr) {
    return { status: 413, code: 'value_too_large', message: sizeErr };
  }

  const limits = await assertWithinLimits(opts.orgId, planId);
  if (opts.newKeyCount > 0) {
    const keys = await countOrgKeys(opts.orgId);
    if (!isUnlimited(plan.maxKeys) && keys + opts.newKeyCount > plan.maxKeys) {
      return {
        status: 403,
        code: 'key_limit',
        message: `Key limit exceeded (${keys}+${opts.newKeyCount} > ${plan.maxKeys})`,
      };
    }
  }

  const addBytes = opts.values.reduce((s, v) => s + utf8Bytes(v), 0);
  if (limits.storageBytes + addBytes > plan.maxStorageBytes) {
    return {
      status: 403,
      code: 'storage_limit',
      message: `Storage limit exceeded (${limits.storageBytes}+${addBytes} > ${plan.maxStorageBytes} bytes)`,
    };
  }

  if (opts.addedSourceWords && opts.addedSourceWords > 0 && !isUnlimited(plan.maxSourceWords)) {
    const words = limits.sourceWords ?? (await sumOrgSourceWords(opts.orgId));
    if (words + opts.addedSourceWords > plan.maxSourceWords) {
      return {
        status: 403,
        code: 'source_words_limit',
        message: `Source word limit exceeded (${words}+${opts.addedSourceWords} > ${plan.maxSourceWords} on ${plan.name})`,
      };
    }
  }

  return null;
}

export async function checkLanguageBudget(
  projectId: string,
  orgId: string,
  planId: string,
): Promise<WriteLimitError | null> {
  const plan = PLANS[(planId as PlanId) || 'free'] ?? PLANS.free;
  if (isUnlimited(plan.maxLanguages)) return null;
  const count = await prisma.projectLanguage.count({ where: { projectId } });
  if (count >= plan.maxLanguages) {
    return {
      status: 403,
      code: 'language_limit',
      message: `Language limit reached (${plan.maxLanguages} on ${plan.name}). Upgrade to Pro for unlimited languages.`,
    };
  }
  void orgId;
  return null;
}

export async function checkNamespaceBudget(
  projectId: string,
  planId: string,
): Promise<WriteLimitError | null> {
  const plan = PLANS[(planId as PlanId) || 'free'] ?? PLANS.free;
  if (isUnlimited(plan.maxNamespaces)) return null;
  const count = await prisma.namespace.count({ where: { projectId } });
  if (count >= plan.maxNamespaces) {
    return {
      status: 403,
      code: 'namespace_limit',
      message: `Namespace limit reached (${plan.maxNamespaces} on ${plan.name}).`,
    };
  }
  return null;
}

export { countWords };
