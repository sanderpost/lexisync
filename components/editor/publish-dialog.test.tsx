// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const i18nState = vi.hoisted(() => ({ lng: 'en' }));

vi.mock('react-i18next', async () =>
  (await import('@/lib/editor-v2/test/i18n')).reactI18nextMock(() => i18nState.lng),
);

import { PublishDialog } from './publish-dialog';

beforeEach(() => {
  i18nState.lng = 'en';
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PublishDialog (UX-01)', () => {
  it('toggles Approved only, sends onlyApproved to /api/publish, and shows post-publish revision & copy actions', async () => {
    const requests: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
        return new Response(
          JSON.stringify({
            ok: true,
            version: 'production',
            entryCount: 12,
            cdnBase: 'https://cdn.example.com',
            cdnTagUrl: 'https://cdn.example.com/p1/production/en/common.json',
          }),
          { status: 200 },
        );
      }),
    );

    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const onPublished = vi.fn();
    render(
      <PublishDialog
        open
        projectId="p1"
        referenceLng="en"
        firstNamespace="common"
        cdnBase="https://cdn.example.com"
        nextRevisionNumber={5}
        counts={{ publishableAll: 18, publishableApproved: 12, draft: 2, unreviewed: 6 }}
        onClose={() => {}}
        onPublished={onPublished}
      />,
    );

    const summary = screen.getByTestId('publish-dialog-summary');
    expect(summary.textContent).toContain('18');
    expect(summary.textContent).toContain('2 drafts will not be published.');

    // Toggle Approved only ON
    fireEvent.click(screen.getByTestId('publish-only-approved-toggle'));
    expect(summary.textContent).toContain('12');
    expect(summary.textContent).toContain('6');

    fireEvent.click(screen.getByTestId('publish-dialog-submit'));

    const success = await screen.findByTestId('publish-dialog-success');
    expect(success).toBeTruthy();
    expect(screen.getByTestId('publish-dialog-revision').textContent).toContain('v5');
    expect(requests).toEqual([
      {
        url: '/api/publish',
        body: { projectId: 'p1', version: 'production', onlyApproved: true },
      },
    ]);
    expect(onPublished).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('publish-copy-cdn'));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'https://cdn.example.com/p1/production/en/common.json',
      ),
    );

    fireEvent.click(screen.getByTestId('publish-copy-sdk'));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('createLexiSyncI18n')),
    );
  });
});
