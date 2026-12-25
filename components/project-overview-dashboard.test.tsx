// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectOverviewData } from '@/lib/project-overview';

const i18nState = vi.hoisted(() => ({ lng: 'en' }));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', async () =>
  (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => i18nState.lng),
);

import { ProjectOverviewDashboard } from './project-overview-dashboard';

function baseData(overrides: Partial<ProjectOverviewData> = {}): ProjectOverviewData {
  return {
    projectId: 'p1',
    projectName: 'Demo App',
    referenceLng: 'en',
    totalKeys: 10,
    sourceFilledKeys: 10,
    publicationCount: 0,
    liveRevision: null,
    liveVersion: 'production',
    lastPublishedAt: null,
    lastPublishedEntryCount: 0,
    readyToPublishCount: 14,
    unpublishedApprovedCount: 10,
    publishableKeyCount: 8,
    changedKeyCount: 0,
    changedLanguageCount: 0,
    totalLanguageCount: 3,
    publishSummary: {
      publishableAll: 14,
      publishableApproved: 10,
      draft: 3,
      unreviewed: 4,
    },
    targetStats: {
      totalSlots: 20,
      reviewed: 6,
      needsReview: 4,
      draft: 3,
      missing: 7,
      filled: 13,
      overallReviewedPct: 30,
    },
    languages: [
      {
        code: 'nl',
        name: 'Dutch',
        totalKeys: 10,
        reviewed: 4,
        needsReview: 2,
        draft: 2,
        missing: 2,
        reviewedPct: 40,
      },
      {
        code: 'de',
        name: 'German',
        totalKeys: 10,
        reviewed: 2,
        needsReview: 2,
        draft: 1,
        missing: 5,
        reviewedPct: 20,
      },
    ],
    activeReleases: [],
    activeVariantCount: 0,
    staleVariantOverrideCount: 0,
    openQualityIssuesCount: 0,
    cdnBase: 'https://cdn.example.com',
    firstNamespace: 'common',
    ...overrides,
  };
}

beforeEach(() => {
  i18nState.lng = 'en';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ProjectOverviewDashboard (UX-01)', () => {
  it('renders unpublished state with 4-step getting-started checklist and SDK snippet', () => {
    render(<ProjectOverviewDashboard initialData={baseData()} />);
    expect(screen.getByTestId('overview-status-badge').textContent).toContain('Not published yet');
    expect(screen.getByTestId('overview-checklist')).toBeTruthy();
    expect(screen.queryByTestId('overview-attention')).toBeNull();
    expect(screen.queryByTestId('overview-releases')).toBeNull();
    expect(screen.getByTestId('overview-step-keys')).toBeTruthy();
    expect(screen.getByTestId('overview-step-translate')).toBeTruthy();
    expect(screen.getByTestId('overview-step-review')).toBeTruthy();
    expect(screen.getByTestId('overview-step-publish')).toBeTruthy();
    expect(screen.getByText(/createLexiSyncI18n/)).toBeTruthy();

    // Clicking Publish opens the shared PublishDialog directly from Overview.
    fireEvent.click(screen.getByTestId('overview-publish-btn'));
    expect(screen.getByTestId('publish-dialog')).toBeTruthy();
  });

  it('renders live with pending changes, Needs attention items, active releases, and language deep links', () => {
    render(
      <ProjectOverviewDashboard
        initialData={baseData({
          publicationCount: 12,
          liveRevision: 'v12',
          lastPublishedAt: '2026-12-24T10:30:00.000Z',
          lastPublishedEntryCount: 28,
          readyToPublishCount: 4,
          unpublishedApprovedCount: 3,
          activeVariantCount: 2,
          staleVariantOverrideCount: 5,
          openQualityIssuesCount: 2,
          activeReleases: [
            {
              id: 'r1',
              name: '2.1.0',
              status: 'frozen',
              frozenAt: '2026-12-20T08:00:00.000Z',
              keyCount: 10,
              isLive: true,
              lastPublishedAt: '2026-12-24T10:30:00.000Z',
            },
          ],
        })}
      />,
    );
    expect(screen.getByTestId('overview-status-badge').textContent).toContain(
      'Live with unpublished changes',
    );
    expect(screen.queryByTestId('overview-checklist')).toBeNull();
    expect(screen.getByTestId('overview-attention')).toBeTruthy();
    expect(screen.getByTestId('overview-attention-drafts')).toBeTruthy();
    expect(screen.getByTestId('overview-attention-missing')).toBeTruthy();
    expect(screen.getByTestId('overview-attention-stale-variants')).toBeTruthy();
    expect(screen.getByTestId('overview-attention-quality')).toBeTruthy();
    expect(screen.getByTestId('overview-attention-unpublished')).toBeTruthy();

    // Active releases summary shown when releases exist.
    const releases = screen.getByTestId('overview-releases');
    expect(within(releases).getByText('2.1.0')).toBeTruthy();

    // Language progress deep links point to /projects/[id]/translations?lang=...&status=...
    expect(screen.getByTestId('overview-lang-nl-reviewed').getAttribute('href')).toBe(
      '/projects/p1/translations?lang=nl&status=reviewed',
    );
    expect(screen.getByTestId('overview-lang-nl-draft').getAttribute('href')).toBe(
      '/projects/p1/translations?lang=nl&status=draft',
    );
    expect(screen.getByTestId('overview-lang-nl-missing').getAttribute('href')).toBe(
      '/projects/p1/translations?lang=nl&status=missing',
    );
  });

  it('renders live & synced All caught up state when all attention items are zero', () => {
    render(
      <ProjectOverviewDashboard
        initialData={baseData({
          publicationCount: 4,
          liveRevision: 'v4',
          lastPublishedAt: '2026-12-24T10:30:00.000Z',
          lastPublishedEntryCount: 30,
          readyToPublishCount: 0,
          unpublishedApprovedCount: 0,
          targetStats: {
            totalSlots: 20,
            reviewed: 20,
            needsReview: 0,
            draft: 0,
            missing: 0,
            filled: 20,
            overallReviewedPct: 100,
          },
          openQualityIssuesCount: 0,
          activeVariantCount: 0,
          staleVariantOverrideCount: 0,
        })}
      />,
    );
    expect(screen.getByTestId('overview-status-badge').textContent).toContain('Live');
    expect(screen.getByTestId('overview-all-caught-up')).toBeTruthy();
    expect(screen.queryByTestId('overview-attention-drafts')).toBeNull();
    expect(screen.queryByTestId('overview-attention-stale-variants')).toBeNull();
  });

  describe('UX-02 KPI cards', () => {
    const kpi = (id: string) => screen.getByTestId(id);

    it('never published: ready card shows publishable keys and all languages, links to all translations', () => {
      render(
        <ProjectOverviewDashboard
          initialData={baseData({ publishableKeyCount: 4, totalLanguageCount: 2 })}
        />,
      );
      expect(kpi('overview-kpi-ready').getAttribute('href')).toBe('/projects/p1/translations');
      expect(kpi('overview-kpi-ready-value').textContent).toBe('4 keys');
      expect(kpi('overview-kpi-ready-subline').textContent).toBe('2 languages');
      expect(kpi('overview-kpi-ready').querySelector('svg')).toBeTruthy();
      expect(kpi('overview-kpi-ready').className).toContain('focus-visible:ring-2');
    });

    it('previously published: ready card shows changed keys and changed languages', () => {
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            publicationCount: 3,
            liveRevision: 'v3',
            lastPublishedAt: '2026-12-24T10:30:00.000Z',
            changedKeyCount: 1,
            changedLanguageCount: 1,
          })}
        />,
      );
      expect(kpi('overview-kpi-ready-value').textContent).toBe('1 key');
      expect(kpi('overview-kpi-ready-subline').textContent).toBe('1 language changed');
    });

    it('previously published and clean: 0 keys, All live', () => {
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            publicationCount: 3,
            lastPublishedAt: '2026-12-24T10:30:00.000Z',
            changedKeyCount: 0,
            changedLanguageCount: 0,
          })}
        />,
      );
      expect(kpi('overview-kpi-ready-value').textContent).toBe('0 keys');
      expect(kpi('overview-kpi-ready-subline').textContent).toBe('All live');
    });

    it('incomplete card counts needs review + draft + missing and breaks down multiple languages', () => {
      render(<ProjectOverviewDashboard initialData={baseData()} />);
      // needsReview 4 + draft 3 + missing 7 = 14
      expect(kpi('overview-kpi-incomplete').textContent).toContain('Incomplete translations');
      expect(kpi('overview-kpi-incomplete-value').textContent).toBe('14');
      // de: 2+1+5 = 8, nl: 2+2+2 = 6
      expect(kpi('overview-kpi-incomplete-subline').textContent).toBe(
        'of 10 keys · de (8), nl (6)',
      );
      expect(kpi('overview-kpi-incomplete').getAttribute('href')).toBe(
        '/projects/p1/translations?status=incomplete',
      );
    });

    it('incomplete card appends +rest when more than two languages are incomplete', () => {
      const lang = (code: string, missing: number) => ({
        code,
        name: code,
        totalKeys: 10,
        reviewed: 10 - missing,
        needsReview: 0,
        draft: 0,
        missing,
        reviewedPct: 0,
      });
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            languages: [lang('nl', 1), lang('de', 3), lang('fr', 2), lang('es', 0)],
            targetStats: {
              totalSlots: 40,
              reviewed: 34,
              needsReview: 0,
              draft: 0,
              missing: 6,
              filled: 34,
              overallReviewedPct: 85,
            },
          })}
        />,
      );
      expect(kpi('overview-kpi-incomplete-subline').textContent).toBe(
        'of 10 keys · de (3), fr (2), +1',
      );
    });

    it('incomplete items in one target language: subline names it and link adds lang', () => {
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            totalKeys: 4,
            languages: [
              {
                code: 'nl',
                name: 'Dutch',
                totalKeys: 4,
                reviewed: 3,
                needsReview: 1,
                draft: 0,
                missing: 0,
                reviewedPct: 75,
              },
            ],
            targetStats: {
              totalSlots: 4,
              reviewed: 3,
              needsReview: 1,
              draft: 0,
              missing: 0,
              filled: 4,
              overallReviewedPct: 75,
            },
          })}
        />,
      );
      expect(kpi('overview-kpi-incomplete-value').textContent).toBe('1');
      expect(kpi('overview-kpi-incomplete-subline').textContent).toBe('of 4 keys · 1 in nl');
      expect(kpi('overview-kpi-incomplete').getAttribute('href')).toBe(
        '/projects/p1/translations?status=incomplete&lang=nl',
      );
      expect(kpi('overview-kpi-reviewed-subline').textContent).toBe('4 keys · 1 target language');
      expect(kpi('overview-kpi-reviewed').getAttribute('href')).toBe(
        '/projects/p1/translations?status=needs_review&lang=nl',
      );
    });

    it('zero incomplete: All keys complete; reviewed card links to reviewed', () => {
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            totalKeys: 1,
            targetStats: {
              totalSlots: 2,
              reviewed: 2,
              needsReview: 0,
              draft: 0,
              missing: 0,
              filled: 2,
              overallReviewedPct: 100,
            },
          })}
        />,
      );
      expect(kpi('overview-kpi-incomplete-value').textContent).toBe('0');
      expect(kpi('overview-kpi-incomplete-subline').textContent).toBe('All 1 key complete');
      expect(kpi('overview-kpi-reviewed').getAttribute('href')).toBe(
        '/projects/p1/translations?status=reviewed',
      );
      expect(kpi('overview-kpi-reviewed-subline').textContent).toBe('1 key · 2 target languages');
    });

    it('reviewed card links to incomplete when below 100% without needs-review items', () => {
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            targetStats: {
              totalSlots: 20,
              reviewed: 15,
              needsReview: 0,
              draft: 2,
              missing: 3,
              filled: 17,
              overallReviewedPct: 75,
            },
          })}
        />,
      );
      expect(kpi('overview-kpi-reviewed').getAttribute('href')).toBe(
        '/projects/p1/translations?status=incomplete',
      );
    });

    it('reviewed card links to needs_review when needs-review items exist', () => {
      render(<ProjectOverviewDashboard initialData={baseData()} />);
      expect(kpi('overview-kpi-reviewed').getAttribute('href')).toBe(
        '/projects/p1/translations?status=needs_review',
      );
    });

    it('Dutch copy uses singular/plural forms', () => {
      i18nState.lng = 'nl';
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            totalKeys: 1,
            publishableKeyCount: 1,
            totalLanguageCount: 1,
            languages: [
              {
                code: 'nl',
                name: 'Dutch',
                totalKeys: 1,
                reviewed: 1,
                needsReview: 0,
                draft: 0,
                missing: 0,
                reviewedPct: 100,
              },
            ],
            targetStats: {
              totalSlots: 1,
              reviewed: 1,
              needsReview: 0,
              draft: 0,
              missing: 0,
              filled: 1,
              overallReviewedPct: 100,
            },
          })}
        />,
      );
      expect(kpi('overview-kpi-ready-value').textContent).toBe('1 key');
      expect(kpi('overview-kpi-ready-subline').textContent).toBe('1 taal');
      expect(kpi('overview-kpi-incomplete').textContent).toContain('Onvolledige vertalingen');
      expect(kpi('overview-kpi-incomplete-subline').textContent).toBe('Alle 1 key compleet');
      expect(kpi('overview-kpi-reviewed-subline').textContent).toBe('1 key · 1 doeltaal');
      cleanup();

      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            publicationCount: 2,
            lastPublishedAt: '2026-12-24T10:30:00.000Z',
            changedKeyCount: 0,
            changedLanguageCount: 0,
          })}
        />,
      );
      expect(kpi('overview-kpi-ready-subline').textContent).toBe('Alles live');
      expect(kpi('overview-kpi-reviewed-subline').textContent).toBe('10 keys · 2 doeltalen');
      expect(kpi('overview-kpi-incomplete-subline').textContent).toBe(
        'van 10 keys · de (8), nl (6)',
      );
      cleanup();

      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            publicationCount: 2,
            lastPublishedAt: '2026-12-24T10:30:00.000Z',
            changedKeyCount: 2,
            changedLanguageCount: 2,
          })}
        />,
      );
      expect(kpi('overview-kpi-ready-value').textContent).toBe('2 keys');
      expect(kpi('overview-kpi-ready-subline').textContent).toBe('2 talen gewijzigd');
    });

    it('needs-review items appear in Needs attention and keep checklist step 3 open', () => {
      const stats = {
        totalSlots: 4,
        reviewed: 3,
        needsReview: 1,
        draft: 0,
        missing: 0,
        filled: 4,
        overallReviewedPct: 75,
      };
      render(
        <ProjectOverviewDashboard
          initialData={baseData({
            publicationCount: 2,
            liveRevision: 'v2',
            lastPublishedAt: '2026-12-24T10:30:00.000Z',
            unpublishedApprovedCount: 0,
            targetStats: stats,
          })}
        />,
      );
      const item = screen.getByTestId('overview-attention-needs-review');
      expect(item.textContent).toContain('1 translation needs review');
      expect(item.querySelector('a')?.getAttribute('href')).toBe(
        '/projects/p1/translations?status=needs_review',
      );
      cleanup();

      render(<ProjectOverviewDashboard initialData={baseData({ targetStats: stats })} />);
      const step = screen.getByTestId('overview-step-review');
      expect(step.querySelector('a')?.getAttribute('href')).toBe(
        '/projects/p1/translations?status=incomplete',
      );
      expect(step.querySelector('.text-emerald-600')).toBeNull();
    });
  });
});
