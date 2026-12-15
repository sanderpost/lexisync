// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => authText(lng, key),
  }),
}));

import { LanguageReviewRequired } from './language-review-required';

const fetchMock = vi.fn();
let ok = true;
beforeEach(() => {
  lng = 'en';
  ok = true;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => ({ ok, json: async () => ({}) }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const box = () => screen.getByRole('checkbox') as HTMLInputElement;

describe('LanguageReviewRequired (P2-05)', () => {
  it('starts from the saved flag and saves the opposite', async () => {
    render(<LanguageReviewRequired projectId="p1" code="nl" initial={false} />);
    expect(box().checked).toBe(false);
    expect(screen.getByText('Review required')).toBeTruthy();
    await act(async () => fireEvent.click(box()));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/projects/p1/languages');
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      code: 'nl',
      reviewRequired: true,
    });
    expect(box().checked).toBe(true);
  });

  it('turns the flag off and says so in Dutch', async () => {
    lng = 'nl';
    render(<LanguageReviewRequired projectId="p1" code="de" initial />);
    expect(screen.getByText('Review vereist')).toBeTruthy();
    expect(screen.getByText(/moeten worden gereviewd/)).toBeTruthy();
    await act(async () => fireEvent.click(box()));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).reviewRequired).toBe(false);
    expect(box().checked).toBe(false);
  });

  it('keeps the previous value when saving fails', async () => {
    ok = false;
    render(<LanguageReviewRequired projectId="p1" code="nl" initial />);
    await act(async () => fireEvent.click(box()));
    expect(box().checked).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('Could not save this setting. Try again.');
  });

  it('ignores a second click while saving', async () => {
    let release: (v: unknown) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((r) => (release = r)));
    render(<LanguageReviewRequired projectId="p1" code="nl" initial={false} />);
    await act(async () => {
      fireEvent.click(box());
    });
    fireEvent.click(box());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => release({ ok: true }));
    expect(box().checked).toBe(true);
  });

  it('has no axe violations', async () => {
    render(<LanguageReviewRequired projectId="p1" code="nl" initial={false} />);
    const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
});
