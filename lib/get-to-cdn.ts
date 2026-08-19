/**
 * "Get to CDN" guided-flow helper.
 *
 * Pure: no DB, no fetch. Given the per-language aggregates plus the project
 * quality config, produces a deterministic, ordered list of steps that the
 * catalog editor banner renders. Each step is one of:
 *
 *   - source_ready         (the reference language itself is 100% filled)
 *   - lang_<code>          (per target language — empty or stale)
 *   - review_<code>        (only when review policy requires approval)
 *   - publish              (synthetic final step — ready iff every preceding
 *                           step is 'ok' and the publish-blocker list is empty)
 *
 * The helper never returns i18n keys — UI can override `title` / `description`
 * with `defaultValue` on `t()` (matches the rest of the dashboard). Strings
 * here are plain English fallbacks.
 *
 * The output shape is intentionally additive — the banner consumes steps +
 * publish blockers; everything else is informational.
 */

import type { QualityConfig, IssueCode } from './quality-config';

export type GetToCdnOrigin = 'human' | 'ai' | 'memory';

export type GetToCdnStepKind = 'source' | 'language' | 'review' | 'publish';

export type GetToCdnStepStatus = 'ok' | 'warn' | 'block';

export type GetToCdnIntent = 'translate' | 'refresh_stale' | 'review' | 'publish' | 'approve_all';

export type GetToCdnBlockerKind =
  | 'empty_value'
  | 'stale_target'
  | 'unapproved_revision'
  | 'placeholder_mismatch'
  | 'invalid_message_syntax'
  | 'missing_plural_form';

export type GetToCdnPerLanguage = {
  languageCode: string;
  total: number;
  filled: number;
  empty: number;
  stale: number;
  unapproved: number;
  errorCount: number;
};

export type GetToCdnProjectLanguage = {
  code: string;
  name?: string;
  isSource?: boolean;
};

export type GetToCdnAction = {
  id: string;
  label: string;
  href?: string;
  intent?: GetToCdnIntent;
  target?: { languageCode?: string };
};

export type GetToCdnStep = {
  id: string;
  order: number;
  kind: GetToCdnStepKind;
  languageCode: string | null;
  title: string;
  description: string;
  status: GetToCdnStepStatus;
  counts: {
    empty?: number;
    stale?: number;
    unapproved?: number;
    errors?: number;
    total?: number;
    filled?: number;
  };
  actions: GetToCdnAction[];
  blockerReason?: GetToCdnBlockerKind | IssueCode | null;
};

export type GetToCdnPublishBlocker = {
  kind: GetToCdnBlockerKind | IssueCode;
  languageCode?: string;
  count: number;
};

export type GetToCdnActionFilter = 'unapproved' | 'empty' | 'stale';

/**
 * One-action shape. `target` and `filter` are additive hints the editor
 * uses to drive its existing flow (translate / refresh_stale / approve_all)
 * with the right language + the right coarse key filter — without the
 * banner needing to import engine-internals.
 */
export type GetToCdnNextAction = {
  id: string;
  label: string;
  intent: GetToCdnIntent;
  target?: { languageCode?: string };
  filter?: GetToCdnActionFilter;
};

/**
 * Single "what to do next" pick for the banner. The editor reads this
 * and forwards it to the existing flow (no new write paths introduced).
 *
 * Primary rule (first match):
 *   1. source status !== ok          → translate(source)
 *   2. first lang step with empty   → translate(lang)
 *   3. first lang step with stale   → refresh_stale(lang)
 *   4. first review step unapproved → approve_all(lang) (NOT review)
 *   5. publish ready                 → publish
 *   6. else                          → null
 *
 * `null` means "everything is ready" — the banner renders the publish CTA.
 */
export type GetToCdnNext = {
  stepId: string;
  action: GetToCdnNextAction;
  reason: string;
} | null;

export type GetToCdnOutput = {
  ready: boolean;
  steps: GetToCdnStep[];
  publish: {
    ready: boolean;
    blockers: GetToCdnPublishBlocker[];
  };
  /** Additive (Slice A). The single primary CTA the banner renders. */
  next: GetToCdnNext;
};

export type ComputeGetToCdnStepsInput = {
  referenceLng: string;
  projectLanguages: GetToCdnProjectLanguage[];
  qualityConfig: QualityConfig | null;
  perLanguage: GetToCdnPerLanguage[];
  reviewRequiredForLang?: (languageCode: string, origin: string) => boolean;
  defaultOrigin?: GetToCdnOrigin;
};

const ZERO_COUNTS = {
  empty: 0,
  stale: 0,
  unapproved: 0,
  errors: 0,
  total: 0,
} as const;

function emptyCounts() {
  return { ...ZERO_COUNTS };
}

/**
 * Compute the next stable order id. We start at 1 and never reuse — the banner
 * uses it as a stable DOM key and to label step chips ("Step 1 of 4").
 */
function stepId(s: Omit<GetToCdnStep, 'order'> & { order: number }) {
  return s;
}

export function computeGetToCdnSteps(input: ComputeGetToCdnStepsInput): GetToCdnOutput {
  const {
    referenceLng,
    projectLanguages,
    qualityConfig,
    perLanguage,
    reviewRequiredForLang,
    defaultOrigin = 'human',
  } = input;

  // Index aggregates by code for O(1) lookup. Missing codes get a zero row so
  // we still emit a step for configured-but-not-yet-created target languages.
  const aggregateByCode = new Map<string, GetToCdnPerLanguage>();
  for (const row of perLanguage) {
    aggregateByCode.set(row.languageCode, row);
  }
  const aggFor = (code: string): GetToCdnPerLanguage =>
    aggregateByCode.get(code) ?? {
      languageCode: code,
      total: 0,
      filled: 0,
      empty: 0,
      stale: 0,
      unapproved: 0,
      errorCount: 0,
    };

  // Resolve source language: prefer the explicit isSource flag, then the
  // referenceLng, then the first project language.
  const source =
    projectLanguages.find((l) => l.isSource)?.code ??
    projectLanguages.find((l) => l.code === referenceLng)?.code ??
    referenceLng;

  // Block-publish gating — default config has the same set as DEFAULT_BLOCK_PUBLISH_ON.
  const blockPublishOn: IssueCode[] = Array.isArray(qualityConfig?.blockPublishOn)
    ? qualityConfig!.blockPublishOn!
    : [];

  const blocksEmpty = blockPublishOn.includes('empty_value');
  const blocksStale = blockPublishOn.includes('stale_target');
  const blocksUnapproved = blockPublishOn.includes('unapproved_revision');

  const reviewFor = (lang: string): boolean => {
    const fn = reviewRequiredForLang;
    if (typeof fn !== 'function') return false;
    try {
      return !!fn(lang, defaultOrigin);
    } catch {
      return false;
    }
  };

  const steps: GetToCdnStep[] = [];
  let order = 0;
  const nextOrder = () => ++order;

  // ─── 1. Source language step ──────────────────────────────────────────────
  const sourceAgg = aggFor(source);
  const sourceOk = sourceAgg.total > 0 && sourceAgg.empty === 0;
  steps.push(
    stepId({
      order: nextOrder(),
      id: 'source_ready',
      kind: 'source',
      languageCode: source,
      title: `Source language ready`,
      description: sourceOk
        ? `${source.toUpperCase()} is 100% filled — reference is good to translate from.`
        : `${source.toUpperCase()} has ${sourceAgg.empty} empty key(s) out of ${sourceAgg.total}. Fill the source first; other languages copy from it.`,
      status: sourceOk ? 'ok' : 'block',
      counts: {
        empty: sourceAgg.empty,
        total: sourceAgg.total,
        filled: sourceAgg.filled,
      },
      actions: sourceOk
        ? []
        : [
            {
              id: 'open_source',
              label: `Open source language (${source.toUpperCase()})`,
              intent: 'translate',
              target: { languageCode: source },
            },
          ],
      blockerReason: sourceOk ? null : 'empty_value',
    }),
  );

  // ─── 2. Per-target-language steps ────────────────────────────────────────
  const targets = projectLanguages
    .filter((l) => l.code !== source && /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/.test(l.code))
    .map((l) => l.code)
    .sort();

  const publishBlockers: GetToCdnPublishBlocker[] = [];

  for (const code of targets) {
    const agg = aggFor(code);
    const counts = {
      empty: agg.empty,
      stale: agg.stale,
      unapproved: agg.unapproved,
      errors: agg.errorCount,
      total: agg.total,
    };

    // Determine status & blocker reason.
    let status: GetToCdnStepStatus = 'ok';
    let blockerReason: GetToCdnBlockerKind | IssueCode | null = null;
    const actions: GetToCdnAction[] = [];

    if (agg.empty > 0) {
      status = 'block';
      blockerReason = 'empty_value';
      actions.push({
        id: `fill_${code}`,
        label: `Translate missing → ${code.toUpperCase()}`,
        intent: 'translate',
        target: { languageCode: code },
      });
      if (blocksEmpty) {
        publishBlockers.push({ kind: 'empty_value', languageCode: code, count: agg.empty });
      }
    } else if (agg.stale > 0) {
      // Stale doesn't always block publish — only when blockPublishOn includes it.
      if (blocksStale) {
        status = 'block';
        blockerReason = 'stale_target';
        publishBlockers.push({ kind: 'stale_target', languageCode: code, count: agg.stale });
      } else {
        status = 'warn';
        blockerReason = null;
      }
      actions.push({
        id: `refresh_${code}`,
        label: `Refresh stale → ${code.toUpperCase()}`,
        intent: 'refresh_stale',
        target: { languageCode: code },
      });
    }

    if (status === 'ok' && agg.errorCount > 0) {
      // Errors that aren't empty / stale — surface as warn so the user can
      // dig in via the Quality tab but still allow publish.
      status = 'warn';
    }

    steps.push(
      stepId({
        order: nextOrder(),
        id: `lang_${code}`,
        kind: 'language',
        languageCode: code,
        title:
          status === 'ok'
            ? `${code.toUpperCase()} ready`
            : status === 'warn'
              ? `${code.toUpperCase()} needs refresh`
              : `${code.toUpperCase()} blocking`,
        description:
          status === 'ok'
            ? `${code.toUpperCase()} is fully translated and up to date.`
            : status === 'warn'
              ? `${agg.stale} key(s) drift from current source. AI refresh recommended but not blocking publish.`
              : `${agg.empty} empty key(s)${agg.stale ? `, ${agg.stale} stale` : ''} — must clear before publish.`,
        status,
        counts,
        actions,
        blockerReason,
      }),
    );

    // ─── 2b. Review step (conditional) ───────────────────────────────────
    if (agg.unapproved > 0 && reviewFor(code)) {
      steps.push(
        stepId({
          order: nextOrder(),
          id: `review_${code}`,
          kind: 'review',
          languageCode: code,
          title: `${code.toUpperCase()} review pending`,
          description: `${agg.unapproved} revision(s) need approval before publish.`,
          status: 'block',
          counts: { unapproved: agg.unapproved },
          actions: [
            {
              id: `review_${code}`,
              label: `Review ${code.toUpperCase()}`,
              intent: 'review',
              target: { languageCode: code },
            },
            {
              id: `approve_all_${code}`,
              label: `Approve all ${code.toUpperCase()}`,
              intent: 'approve_all',
              target: { languageCode: code },
            },
          ],
          blockerReason: 'unapproved_revision',
        }),
      );
      if (blocksUnapproved) {
        publishBlockers.push({
          kind: 'unapproved_revision',
          languageCode: code,
          count: agg.unapproved,
        });
      }
    } else if (agg.unapproved > 0) {
      // Review not required but the count is non-zero — warn (counts only).
      steps.push(
        stepId({
          order: nextOrder(),
          id: `review_${code}`,
          kind: 'review',
          languageCode: code,
          title: `${code.toUpperCase()} review pending`,
          description: `${agg.unapproved} revision(s) awaiting review (not blocking).`,
          status: 'warn',
          counts: { unapproved: agg.unapproved },
          actions: [
            {
              id: `review_${code}`,
              label: `Review ${code.toUpperCase()}`,
              intent: 'review',
              target: { languageCode: code },
            },
          ],
          blockerReason: null,
        }),
      );
    }
  }

  // ─── 3. Publish step ────────────────────────────────────────────────────
  // Aggregate duplicate blocker kinds into a single per-kind total for the
  // banner summary; keep per-language detail in counts/labels.
  const aggregated = new Map<string, number>();
  for (const b of publishBlockers) {
    aggregated.set(b.kind, (aggregated.get(b.kind) ?? 0) + b.count);
  }
  const aggregatedBlockers: GetToCdnPublishBlocker[] = [...aggregated.entries()].map(
    ([kind, count]) => ({ kind: kind as GetToCdnBlockerKind | IssueCode, count }),
  );

  const allPrecedingOk = steps.every((s) => s.status === 'ok');
  const publishReady = allPrecedingOk && aggregatedBlockers.length === 0;

  steps.push(
    stepId({
      order: nextOrder(),
      id: 'publish',
      kind: 'publish',
      languageCode: null,
      title: publishReady ? 'Ready to publish' : 'Publish blocked',
      description: publishReady
        ? 'All gates green. Ship the working copy to the CDN.'
        : aggregatedBlockers.length === 0
          ? 'One or more language steps need attention before publish.'
          : aggregatedBlockers.map((b) => `${b.count} ${b.kind.replace(/_/g, ' ')}`).join(' · '),
      status: publishReady ? 'ok' : 'block',
      counts: emptyCounts(),
      actions: publishReady
        ? [{ id: 'publish_now', label: 'Publish to production', intent: 'publish' }]
        : [],
      blockerReason: publishReady ? null : (aggregatedBlockers[0]?.kind ?? null),
    }),
  );

  // ─── next: pick the ONE primary action the banner should surface. ─────
  // First match wins (per the primary rule in the doc-comment above).
  // We pick from `steps` so helper ordering is the single source of truth
  // for both the list and the CTA — no drift between "what's next" and
  // "what's still blocking".
  let next: GetToCdnNext = null;

  const pickFrom = (s: GetToCdnStep, action: GetToCdnAction, reason: string) => {
    // action.intent is always set on actions the helper emits; we keep a
    // safe default for forward-compat (when an action row has none).
    const intent: GetToCdnNextAction['intent'] = action.intent ?? 'publish';
    const target = action.target;
    next = {
      stepId: s.id,
      action: {
        id: action.id,
        label: action.label,
        intent,
        ...(target ? { target } : {}),
        ...(intent === 'approve_all' ? { filter: 'unapproved' as const } : {}),
        ...(intent === 'refresh_stale' ? { filter: 'stale' as const } : {}),
        ...(intent === 'translate' && s.kind === 'language' && s.counts.empty
          ? { filter: 'empty' as const }
          : {}),
      },
      reason,
    };
  };

  // 1. Source not ready → translate (the source has empties).
  const sourceStep = steps.find((s) => s.id === 'source_ready');
  if (sourceStep && sourceStep.status !== 'ok') {
    const open = sourceStep.actions.find((a) => a.intent === 'translate');
    if (open) {
      pickFrom(
        sourceStep,
        open,
        sourceStep.counts.empty
          ? `Reference language (${source!.toUpperCase()}) has ${sourceStep.counts.empty} empty key(s)`
          : `Reference language (${source!.toUpperCase()}) needs filling first`,
      );
    }
  }

  // 2. first language step with empty  → translate
  // 3. first language step with stale  → refresh_stale
  if (!next) {
    for (const s of steps) {
      if (s.kind !== 'language') continue;
      if (s.counts.empty && s.counts.empty > 0) {
        const a = s.actions.find((x) => x.intent === 'translate');
        if (a) {
          pickFrom(
            s,
            a,
            `${s.languageCode!.toUpperCase()}: ${s.counts.empty} empty key(s) need translation`,
          );
          break;
        }
      }
    }
  }
  if (!next) {
    for (const s of steps) {
      if (s.kind !== 'language') continue;
      if (s.counts.stale && s.counts.stale > 0) {
        const a = s.actions.find((x) => x.intent === 'refresh_stale');
        if (a) {
          pickFrom(
            s,
            a,
            `${s.languageCode!.toUpperCase()}: ${s.counts.stale} stale key(s) need a refresh`,
          );
          break;
        }
      }
    }
  }

  // 4. first review step with unapproved → approve_all (NOT review)
  if (!next) {
    for (const s of steps) {
      if (s.kind !== 'review') continue;
      if (!(s.counts.unapproved && s.counts.unapproved > 0)) continue;
      // Prefer the approve_all action (the primary "one click" CTA).
      const a =
        s.actions.find((x) => x.intent === 'approve_all') ??
        s.actions.find((x) => x.intent === 'review');
      if (a) {
        pickFrom(
          s,
          a,
          `${s.languageCode!.toUpperCase()}: ${s.counts.unapproved} revision(s) need approval`,
        );
        break;
      }
    }
  }

  // 5. Publish ready (or at least one publish action present) → publish.
  if (!next) {
    const pub = steps.find((s) => s.id === 'publish');
    if (pub && pub.status === 'ok') {
      const a = pub.actions.find((x) => x.intent === 'publish');
      if (a) pickFrom(pub, a, 'All gates green — ready to publish');
    }
  }

  return {
    ready: publishReady,
    steps,
    publish: { ready: publishReady, blockers: aggregatedBlockers },
    next,
  };
}
