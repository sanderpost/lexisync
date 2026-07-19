import { PLANS, type PlanId, utf8Bytes } from '@/lib/plans';
import {
  assertBatchValueSizes,
  assertWithinLimits,
  countOrgKeys,
} from '@/lib/subscription';

export type WriteLimitError = { status: number; code: string; message: string };

/**
 * Call before bulk upserts. `newKeyCount` = how many NEW keys this request may create.
 * `values` = translation strings being written (for size + storage).
 */
export async function checkWriteBudget(opts: {
  orgId: string;
  planId: string;
  newKeyCount: number;
  values: string[];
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
    if (keys + opts.newKeyCount > plan.maxKeys) {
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

  return null;
}
