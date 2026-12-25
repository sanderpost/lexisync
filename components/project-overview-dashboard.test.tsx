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
});
