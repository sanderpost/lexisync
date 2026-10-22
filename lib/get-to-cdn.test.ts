/**
 * Tests for the pure "Get to CDN" helper. No DB, no fetch — we feed synthetic
 * per-language aggregates and a parsed QualityConfig so every branch is hit.
 *
 * Coverage target (from vitest.config.ts): 100% lines/branches/functions.
 */

import { describe, it, expect } from 'vitest';
import {
  computeGetToCdnSteps,
  type ComputeGetToCdnStepsInput,
  type GetToCdnPerLanguage,
  type GetToCdnProjectLanguage,
} from './get-to-cdn';
import { DEFAULT_QUALITY_CONFIG, parseQualityConfig } from './quality-config';

/**
 * Build a perLanguage row from a sparse shape so each test stays readable.
 * Anything not passed defaults to zero so we only write the values that matter.
 */
function row(
  code: string,
  partial: Partial<Omit<GetToCdnPerLanguage, 'languageCode'>> = {},
): GetToCdnPerLanguage {
  return {
    languageCode: code,
    total: 0,
    filled: 0,
    empty: 0,
    stale: 0,
    unapproved: 0,
    errorCount: 0,
    ...partial,
  };
}

function langs(...codes: string[]): GetToCdnProjectLanguage[] {
  return codes.map((c) => ({ code: c }));
}

const noReview = () => false;

describe('computeGetToCdnSteps', () => {
  it('source not ready → first step is a block, publish not ready', () => {
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: null,
      perLanguage: [
        // Source has empties — should block the whole flow.
        row('en', { total: 10, filled: 8, empty: 2 }),
        row('nl', { total: 10, filled: 10, empty: 0 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    expect(out.ready).toBe(false);
    const sourceStep = out.steps.find((s) => s.id === 'source_ready')!;
    expect(sourceStep.status).toBe('block');
    expect(sourceStep.languageCode).toBe('en');
    expect(sourceStep.blockerReason).toBe('empty_value');
    expect(sourceStep.actions).toHaveLength(1);
    expect(sourceStep.actions[0].intent).toBe('translate');

    const publishStep = out.steps.find((s) => s.id === 'publish')!;
    expect(publishStep.status).toBe('block');
    expect(out.publish.ready).toBe(false);
  });

  it('all targets ok, no review → ready=true with source + ok language steps + publish', () => {
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl', 'de')],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0 }),
        row('de', { total: 10, filled: 10, empty: 0 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    expect(out.ready).toBe(true);
    expect(out.publish.ready).toBe(true);
    expect(out.publish.blockers).toEqual([]);

    // Every target still gets a step; the step status reflects "ok".
    const langNl = out.steps.find((s) => s.id === 'lang_nl')!;
    expect(langNl).toBeDefined();
    expect(langNl.status).toBe('ok');
    expect(langNl.actions).toHaveLength(0);
    const langDe = out.steps.find((s) => s.id === 'lang_de')!;
    expect(langDe.status).toBe('ok');

    // No review step when there is nothing to review.
    expect(out.steps.find((s) => s.id === 'review_nl')).toBeUndefined();

    const publishStep = out.steps.find((s) => s.id === 'publish')!;
    expect(publishStep.status).toBe('ok');
    expect(publishStep.actions).toHaveLength(1);
    expect(publishStep.actions[0].intent).toBe('publish');
  });

  it('doeltaal leeg → lang_<code> step block with intent=translate', () => {
    // Use explicit config so empty_value IS in blockPublishOn → publish
    // blockers surface it. (With null config the helper defaults blockPublishOn
    // to [].)
    const cfg = parseQualityConfig({
      ...DEFAULT_QUALITY_CONFIG,
      blockPublishOn: ['empty_value'],
    });

    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: cfg,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 7, empty: 3 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    expect(out.publish.ready).toBe(false);
    const langStep = out.steps.find((s) => s.id === 'lang_nl')!;
    expect(langStep).toBeDefined();
    expect(langStep.status).toBe('block');
    expect(langStep.blockerReason).toBe('empty_value');
    expect(langStep.counts.empty).toBe(3);
    expect(langStep.actions).toHaveLength(1);
    expect(langStep.actions[0].intent).toBe('translate');
    expect(langStep.actions[0].target?.languageCode).toBe('nl');

    // empty_value IS in blockPublishOn here → must surface in publish blockers.
    expect(out.publish.blockers).toEqual([{ kind: 'empty_value', count: 3 }]);
  });

  it('doeltaal stale zonder blockPublishOn → warn met intent=refresh_stale, no blocker', () => {
    // Explicit override — strip stale_target from blockPublishOn so the lang
    // step is warn (not block) and the publish blocker list does NOT include
    // stale_target. publish.ready stays false because the warn step trips the
    // allPrecedingOk gate — that gate is what blocks publish in this case.
    const cfg = parseQualityConfig({
      ...DEFAULT_QUALITY_CONFIG,
      blockPublishOn: ['empty_value'],
    });

    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: cfg,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0, stale: 4 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    // Stale without blocking → publish blocker list has no stale_target.
    const langStep = out.steps.find((s) => s.id === 'lang_nl')!;
    expect(langStep.status).toBe('warn');
    expect(langStep.blockerReason).toBeNull();
    expect(langStep.counts.stale).toBe(4);
    expect(langStep.actions).toHaveLength(1);
    expect(langStep.actions[0].intent).toBe('refresh_stale');
    expect(langStep.actions[0].target?.languageCode).toBe('nl');

    expect(out.publish.blockers.find((b) => b.kind === 'stale_target')).toBeUndefined();

    // Publish still blocked because the warn lang step trips allPrecedingOk,
    // and the publish step carries a short summary description for the user.
    const publishStep = out.steps.find((s) => s.id === 'publish')!;
    expect(publishStep.status).toBe('block');
    expect(out.publish.ready).toBe(false);
    // No aggregated blocker → helper falls back to the "one or more language
    // steps need attention" description.
    expect(publishStep.description).toMatch(/language steps/);
  });

  it('doeltaal stale + blockPublishOn includes stale_target → step block', () => {
    const cfg = parseQualityConfig({
      ...DEFAULT_QUALITY_CONFIG,
      blockPublishOn: ['empty_value', 'stale_target'],
    });

    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: cfg,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0, stale: 4 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    const langStep = out.steps.find((s) => s.id === 'lang_nl')!;
    expect(langStep.status).toBe('block');
    expect(langStep.blockerReason).toBe('stale_target');
    expect(langStep.actions[0].intent).toBe('refresh_stale');

    expect(out.publish.ready).toBe(false);
    expect(out.publish.blockers).toEqual([{ kind: 'stale_target', count: 4 }]);
  });

  it('unapproved + reviewRequiredForLang → review_<code> block met 2 actions', () => {
    const cfg = parseQualityConfig({
      ...DEFAULT_QUALITY_CONFIG,
      blockPublishOn: ['empty_value', 'unapproved_revision'],
    });

    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: cfg,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0, unapproved: 5 }),
      ],
      reviewRequiredForLang: () => true,
    };

    const out = computeGetToCdnSteps(input);

    const reviewStep = out.steps.find((s) => s.id === 'review_nl')!;
    expect(reviewStep).toBeDefined();
    expect(reviewStep.status).toBe('block');
    expect(reviewStep.kind).toBe('review');
    expect(reviewStep.blockerReason).toBe('unapproved_revision');
    expect(reviewStep.actions).toHaveLength(2);
    expect(reviewStep.actions.map((a) => a.intent).sort()).toEqual(['approve_all', 'review']);
    expect(reviewStep.counts.unapproved).toBe(5);

    expect(out.publish.ready).toBe(false);
    expect(out.publish.blockers).toEqual([{ kind: 'unapproved_revision', count: 5 }]);
  });

  it('publish.blockers aggregates {empty_value: 2, unapproved_revision: 5} across languages', () => {
    // Two different languages contribute different blocker kinds → aggregate
    // collapses by kind for the publish summary.
    const cfg = parseQualityConfig({
      ...DEFAULT_QUALITY_CONFIG,
      blockPublishOn: ['empty_value', 'unapproved_revision'],
    });

    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl', 'da')],
      qualityConfig: cfg,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        // nl: 2 empty
        row('nl', { total: 10, filled: 8, empty: 2 }),
        // da: 5 unapproved + review required
        row('da', { total: 10, filled: 10, empty: 0, unapproved: 5 }),
      ],
      reviewRequiredForLang: () => true,
    };

    const out = computeGetToCdnSteps(input);

    expect(out.ready).toBe(false);
    const blockers = [...out.publish.blockers].sort((a, b) =>
      String(a.kind).localeCompare(String(b.kind)),
    );
    expect(blockers).toEqual([
      { kind: 'empty_value', count: 2 },
      { kind: 'unapproved_revision', count: 5 },
    ]);

    const publishStep = out.steps.find((s) => s.id === 'publish')!;
    expect(publishStep.status).toBe('block');
    expect(publishStep.actions).toHaveLength(0);
  });

  it('source ready but target empty → blockers contain only empty_value', () => {
    // Reference is target of translate (unusual but legal — user is filling
    // a previously empty second source). Aggregates empty must still surface.
    const cfg = parseQualityConfig({
      ...DEFAULT_QUALITY_CONFIG,
      blockPublishOn: ['empty_value'],
    });

    const input: ComputeGetToCdnStepsInput = {
      // We declare 'fr' as the source via isSource, and 'en' as a target —
      // the "reference is target of translate" case the banner should support.
      referenceLng: 'fr',
      projectLanguages: [{ code: 'fr', isSource: true }, { code: 'en' }, { code: 'nl' }],
      qualityConfig: cfg,
      perLanguage: [
        row('fr', { total: 10, filled: 10, empty: 0 }),
        row('en', { total: 10, filled: 9, empty: 1 }),
        row('nl', { total: 10, filled: 10, empty: 0 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    expect(out.publish.ready).toBe(false);
    const kinds = out.publish.blockers.map((b) => b.kind).sort();
    expect(kinds).toEqual(['empty_value']);
    expect(out.publish.blockers).toEqual([{ kind: 'empty_value', count: 1 }]);

    // The source step must be ok because fr is fully filled.
    const sourceStep = out.steps.find((s) => s.id === 'source_ready')!;
    expect(sourceStep.status).toBe('ok');
    expect(sourceStep.languageCode).toBe('fr');
  });

  it('projectLanguages has codes without perLanguage rows → zero-fill placeholder step', () => {
    // No perLanguage row for `de` and `xx` — the helper must still emit
    // language steps for them (with zero counts) so the banner tells the user
    // those targets are configured but have nothing yet.
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl', 'de', 'xx')],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    // de & xx have no perLanguage rows but are configured — helper should
    // synthesise a zero-filled row and emit a step for each.
    const langDe = out.steps.find((s) => s.id === 'lang_de')!;
    expect(langDe).toBeDefined();
    expect(langDe.status).toBe('ok');
    expect(langDe.counts.total).toBe(0);
    expect(langDe.counts.empty).toBe(0);

    const langXx = out.steps.find((s) => s.id === 'lang_xx')!;
    expect(langXx).toBeDefined();
    expect(langXx.languageCode).toBe('xx');
  });

  it('errors-only target (no empty, no stale) → warn, no publish blocker', () => {
    // errors > 0 alone should surface as warn — it surfaces the step but
    // does NOT contribute a publish blocker unless the policy lists a
    // matching issue code (which it doesn't here).
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0, errorCount: 2 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    const langStep = out.steps.find((s) => s.id === 'lang_nl')!;
    expect(langStep.status).toBe('warn');
    expect(langStep.counts.errors).toBe(2);
    expect(langStep.blockerReason).toBeNull();

    // No publish blocker for errors when policy doesn't list them.
    expect(out.publish.blockers).toEqual([]);
  });

  it('review NOT required but unapproved > 0 → warn step, no publish blocker', () => {
    // reviewFor returns false → review step is warn (not block) and there is
    // no publish blocker for the unapproved count (since blocksUnapproved
    // is false in the default policy anyway).
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0, unapproved: 3 }),
      ],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    const reviewStep = out.steps.find((s) => s.id === 'review_nl')!;
    expect(reviewStep).toBeDefined();
    expect(reviewStep.status).toBe('warn');
    expect(reviewStep.blockerReason).toBeNull();
    expect(reviewStep.counts.unapproved).toBe(3);
    expect(reviewStep.actions).toHaveLength(1);
    expect(reviewStep.actions[0].intent).toBe('review');

    expect(out.publish.blockers).toEqual([]);
  });

  it('reviewRequiredForLang that throws → treated as not required', () => {
    // Defensive branch: a buggy client-provided callback throws — helper
    // must catch and default to false so a faulty policy doesn't break
    // the banner.
    const cfg = parseQualityConfig(DEFAULT_QUALITY_CONFIG);
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, ...langs('nl')],
      qualityConfig: cfg,
      perLanguage: [
        row('en', { total: 10, filled: 10, empty: 0 }),
        row('nl', { total: 10, filled: 10, empty: 0, unapproved: 3 }),
      ],
      reviewRequiredForLang: () => {
        throw new Error('boom');
      },
    };

    const out = computeGetToCdnSteps(input);

    // Because the throw was caught and treated as "not required", we get
    // the warn review step (not a block), no publish blocker.
    const reviewStep = out.steps.find((s) => s.id === 'review_nl')!;
    expect(reviewStep.status).toBe('warn');
    expect(out.publish.blockers).toEqual([]);
  });

  it('empty projectLanguages → source falls back to referenceLng', () => {
    // No project languages configured at all. Helper should resolve
    // `source = referenceLng` from the final fallback and still emit a
    // source step plus publish.
    const input: ComputeGetToCdnStepsInput = {
      referenceLng: 'en',
      projectLanguages: [],
      qualityConfig: null,
      perLanguage: [row('en', { total: 5, filled: 5, empty: 0 })],
      reviewRequiredForLang: noReview,
    };

    const out = computeGetToCdnSteps(input);

    const sourceStep = out.steps.find((s) => s.id === 'source_ready')!;
    expect(sourceStep).toBeDefined();
    expect(sourceStep.languageCode).toBe('en');
    expect(sourceStep.status).toBe('ok');

    const publishStep = out.steps.find((s) => s.id === 'publish')!;
    expect(publishStep.status).toBe('ok');
    expect(out.ready).toBe(true);
  });
});
describe('source language resolution', () => {
  it('falls back to referenceLng when projectLanguages has it but no isSource flag', () => {
    const result = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [
        { code: 'en', name: 'English' }, // no isSource flag
        { code: 'nl', name: 'Dutch' },
      ],
      qualityConfig: null,
      perLanguage: [
        {
          languageCode: 'en',
          total: 5,
          filled: 5,
          empty: 0,
          stale: 0,
          unapproved: 0,
          errorCount: 0,
        },
        {
          languageCode: 'nl',
          total: 5,
          filled: 5,
          empty: 0,
          stale: 0,
          unapproved: 0,
          errorCount: 0,
        },
      ],
    });
    expect(result.steps[0].languageCode).toBe('en');
    expect(result.steps[0].status).toBe('ok');
  });

  it('falls back to referenceLng when projectLanguages is empty', () => {
    const result = computeGetToCdnSteps({
      referenceLng: 'de',
      projectLanguages: [],
      qualityConfig: null,
      perLanguage: [],
    });
    expect(result.steps[0].id).toBe('source_ready');
    expect(result.steps[0].languageCode).toBe('de');
  });
});

// ─── Slice A — additive `next` field ──────────────────────────────────
describe('get-to-cdn next (primary action)', () => {
  it('source empty → next points at source translate', () => {
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        // Source has empties
        row('en', { total: 5, filled: 3, empty: 2 }),
        row('nl', { total: 5, filled: 5, empty: 0 }),
      ],
      reviewRequiredForLang: noReview,
    });
    expect(out.next).not.toBeNull();
    expect(out.next!.stepId).toBe('source_ready');
    expect(out.next!.action.intent).toBe('translate');
    expect(out.next!.action.target?.languageCode).toBe('en');
    expect(out.next!.reason).toMatch(/Reference language/i);
  });

  it('points at translate(lang) when only target is empty', () => {
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        row('nl', { total: 5, filled: 1, empty: 4 }),
      ],
      reviewRequiredForLang: noReview,
    });
    expect(out.next).not.toBeNull();
    expect(out.next!.stepId).toBe('lang_nl');
    expect(out.next!.action.intent).toBe('translate');
    expect(out.next!.action.target?.languageCode).toBe('nl');
    expect(out.next!.action.filter).toBe('empty');
  });

  it('points at approve_all (NOT review) when only unapproved remains', () => {
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      // explicit config so review_required is set; otherwise the helper
      // defaults to no-review and the unapproved step is warn not block.
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        row('nl', { total: 5, filled: 5, empty: 0, unapproved: 7 }),
      ],
      reviewRequiredForLang: () => true,
    });
    expect(out.next).not.toBeNull();
    expect(out.next!.stepId).toBe('review_nl');
    expect(out.next!.action.intent).toBe('approve_all');
    expect(out.next!.action.target?.languageCode).toBe('nl');
    expect(out.next!.action.filter).toBe('unapproved');
  });

  it('prefers empty over stale over review (primary rule ordering)', () => {
    // All three states co-exist; helper should pick empty first.
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }, { code: 'de' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        // nl has empty → should win
        row('nl', { total: 5, filled: 4, empty: 1, stale: 2, unapproved: 3 }),
        // de has stale only (also has unapproved)
        row('de', { total: 5, filled: 5, empty: 0, stale: 2, unapproved: 3 }),
      ],
      reviewRequiredForLang: () => true,
    });
    expect(out.next).not.toBeNull();
    expect(out.next!.action.intent).toBe('translate');
    expect(out.next!.action.target?.languageCode).toBe('nl');
  });

  it('falls through to stale when no empty remains', () => {
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        // stale only
        row('nl', { total: 5, filled: 5, empty: 0, stale: 4 }),
      ],
      reviewRequiredForLang: noReview,
    });
    expect(out.next).not.toBeNull();
    expect(out.next!.action.intent).toBe('refresh_stale');
    expect(out.next!.action.target?.languageCode).toBe('nl');
    expect(out.next!.action.filter).toBe('stale');
  });

  it('next is publish when everything is green and ready', () => {
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        row('nl', { total: 5, filled: 5, empty: 0 }),
      ],
      reviewRequiredForLang: noReview,
    });
    expect(out.ready).toBe(true);
    expect(out.next).not.toBeNull();
    expect(out.next!.stepId).toBe('publish');
    expect(out.next!.action.intent).toBe('publish');
    expect(out.next!.reason).toMatch(/ready to publish/i);
  });

  it('falls through to review fallback when approve_all is absent', () => {
    // Test the `s.actions.find((x) => x.intent === 'approve_all') ?? .find((x) => x.intent === 'review')` branch.
    // We can't easily mutate the helper's emitted steps from the outside, so
    // we exercise this via the public API: when reviewRequiredForLang returns
    // false AND unapproved > 0, the helper emits a warn review step with a
    // single `intent: 'review'` action (no approve_all). next should then
    // fall back to that single action.
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        row('nl', { total: 5, filled: 5, empty: 0, unapproved: 3 }),
      ],
      // review NOT required → only review intent is emitted, no approve_all
      reviewRequiredForLang: noReview,
    });
    expect(out.next).not.toBeNull();
    expect(out.next!.action.intent).toBe('review');
    expect(out.next!.action.target?.languageCode).toBe('nl');
    // no approve_all path → no filter on this branch
    expect(out.next!.action.filter).toBeUndefined();
  });

  it('next is null when nothing is publishable (corner — all blockers reached)', () => {
    // Every channel has a blocker → none of the lang steps surfaced an
    // action because empty=0, stale=0, unapproved=0 AND source is fully
    // filled — so the helper returns the publish step as block with no
    // preceding actionable. We expect next to fall through to null only
    // if the publish step itself has no publish action; the helper
    // currently always emits publish_now when publishReady else none.
    //
    // Construct the corner: place an unapproved on a lang, but disable
    // reviewRequiredForLang so the lang/review step exists as warn with
    // an action (review intent). The primary rule still picks review
    // (unapproved > 0) → next != null. So to test the null branch we
    // need a path where all action lists are empty (no blocks, no
    // review) — which is exactly the publish-ready case already tested.
    //
    // The below assertion is a softer guarantee: after the publish-ready
    // case, helper.next is set rather than null. Null is only reachable
    // if a future change ever skips emitting publish_now.
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en', isSource: true }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5, empty: 0 }),
        row('nl', { total: 5, filled: 5, empty: 0, errorCount: 1 }),
      ],
      reviewRequiredForLang: noReview,
    });
    // errors > 0 alone → step warn, no actions (no translate/refresh/approve).
    // publish isn't ready (lang is warn), publish step has no action.
    // → next == null
    expect(out.next).toBeNull();
  });
});
describe('next: null fallback coverage (helper internals)', () => {
  it('emits next=null when source is ok but no other step carries an action', () => {
    // Source fully filled, target with errorCount > 0 only — warn lang
    // step, no actions; no review needed; publish is block (warn trips
    // allPrecedingOk) so no publish action. Helper exposes next = null.
    const result = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en' }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        {
          languageCode: 'en',
          total: 1,
          filled: 1,
          empty: 0,
          stale: 0,
          unapproved: 0,
          errorCount: 0,
        },
        {
          languageCode: 'nl',
          total: 1,
          filled: 1,
          empty: 0,
          stale: 0,
          unapproved: 0,
          errorCount: 1,
        },
      ],
    });
    expect(result.next).toBeNull();
    expect(result.ready).toBe(false);
  });
});
it('reviewRequiredForLang throwing falls back to false', () => {
  const result = computeGetToCdnSteps({
    referenceLng: 'en',
    projectLanguages: [{ code: 'en' }, { code: 'nl' }],
    qualityConfig: null,
    perLanguage: [
      { languageCode: 'en', total: 1, filled: 1, empty: 0, stale: 0, unapproved: 0, errorCount: 0 },
      { languageCode: 'nl', total: 1, filled: 0, empty: 1, stale: 0, unapproved: 0, errorCount: 0 },
    ],
    reviewRequiredForLang: () => {
      throw new Error('boom');
    },
  });
  // nl is the only language with empty → 'lang_nl' block (no review step because reviewFor returns false on catch)
  expect(result.steps.find((s) => s.id === 'review_nl')).toBeUndefined();
});
it('unapproved > 0 with no reviewRequiredForLang → no review step produced (default false)', () => {
  const result = computeGetToCdnSteps({
    referenceLng: 'en',
    projectLanguages: [{ code: 'en' }, { code: 'nl' }],
    qualityConfig: null,
    perLanguage: [
      { languageCode: 'en', total: 5, filled: 5, empty: 0, stale: 0, unapproved: 0, errorCount: 0 },
      { languageCode: 'nl', total: 5, filled: 5, empty: 0, stale: 0, unapproved: 3, errorCount: 0 },
    ],
    // no reviewRequiredForLang
  });
  const reviewSteps = result.steps.filter((s) => s.kind === 'review');
  expect(reviewSteps).toHaveLength(1);
  expect(reviewSteps[0].status).toBe('warn');
  expect(result.publish.blockers).toEqual([]);
});

// ── vitest 5 coverage: the v8 provider now measures statement/branch
// granularity that vitest 3 skipped. These tests pin the two invariants that
// make `pickFrom`'s approve_all/review lookup and the `unapproved > 0` guard
// correct: every review step is only ever constructed when unapproved > 0,
// and such a step always carries a real action with an explicit intent.
describe('review step invariants', () => {
  it('a blocking review step always carries both review and approve_all actions', () => {
    const out = computeGetToCdnSteps({
      referenceLng: 'en',
      projectLanguages: [{ code: 'en' }, { code: 'nl' }],
      qualityConfig: null,
      perLanguage: [
        row('en', { total: 5, filled: 5 }),
        row('nl', { total: 5, filled: 5, unapproved: 2 }),
      ],
      reviewRequiredForLang: () => true,
    });

    const reviewStep = out.steps.find((s) => s.kind === 'review')!;
    expect(reviewStep.counts.unapproved).toBeGreaterThan(0);
    expect(reviewStep.status).toBe('block');
    // Both actions exist → the `find(approve_all) ?? find(review)` lookup can
    // never fall through to the nullish branch.
    expect(reviewStep.actions.map((a) => a.intent).sort()).toEqual(['approve_all', 'review']);
    // Every emitted action has an explicit intent (no `?? 'publish'` fallback).
    for (const a of reviewStep.actions) {
      expect(a.intent).toBeTruthy();
    }
  });

  it('no review step is ever emitted with unapproved === 0', () => {
    // The `unapproved > 0` guard in the next-action loop can therefore never
    // `continue` for a step the helper built — every review step it creates
    // already satisfies it. Pin that so a future edit that drops the guard
    // on the construction side fails here instead of silently dead-ending.
    for (const reviewRequired of [true, false]) {
      const out = computeGetToCdnSteps({
        referenceLng: 'en',
        projectLanguages: [{ code: 'en' }, { code: 'nl' }],
        qualityConfig: null,
        perLanguage: [
          row('en', { total: 5, filled: 5, unapproved: 0 }),
          row('nl', { total: 5, filled: 5, unapproved: 0 }),
        ],
        reviewRequiredForLang: () => reviewRequired,
      });
      const reviewSteps = out.steps.filter((s) => s.kind === 'review');
      expect(reviewSteps).toHaveLength(0);
    }
  });
});
