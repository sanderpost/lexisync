// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      authText(lng, key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? '')),
  }),
}));

import { ReviewQueueThreshold } from './review-queue-threshold';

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

const input = () => screen.getByRole('textbox') as HTMLInputElement;
const saveBtn = () => screen.getByRole('button') as HTMLButtonElement;
const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));

describe('ReviewQueueThreshold', () => {
  it('shows the current limit, or the default as placeholder, and saves only a change', () => {
    render(<ReviewQueueThreshold projectId="p1" initial={40} />);
    expect(input().value).toBe('40');
    expect(saveBtn().disabled).toBe(true);
    cleanup();
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    expect(input().value).toBe('');
    expect(input().placeholder).toBe('25');
    expect(screen.getByText(/default \(25\)/)).toBeTruthy();
    expect(saveBtn().disabled).toBe(true);
  });

  it('saves a number with PATCH and then waits for the next change', async () => {
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    fireEvent.change(input(), { target: { value: ' 50 ' } });
    expect(saveBtn().disabled).toBe(false);
    await act(async () => fireEvent.click(saveBtn()));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/projects/p1');
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
    expect(bodies()).toEqual([{ reviewQueueThreshold: 50 }]);
    expect(screen.getByRole('status').textContent).toBe('Saved.');
    expect(saveBtn().disabled).toBe(true);
  });

  it('clears the limit with null (the default)', async () => {
    render(<ReviewQueueThreshold projectId="p1" initial={40} />);
    fireEvent.change(input(), { target: { value: '' } });
    await act(async () => fireEvent.click(saveBtn()));
    expect(bodies()).toEqual([{ reviewQueueThreshold: null }]);
  });

  it('refuses anything but a whole number from 1 to 100000 without calling the API', async () => {
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    for (const bad of ['0', '-3', '2.5', 'abc', '100001']) {
      fireEvent.change(input(), { target: { value: bad } });
      await act(async () => fireEvent.click(saveBtn()));
      expect(screen.getByRole('alert').textContent).toContain('1 to 100000');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: '7' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when saving fails, and keeps the button usable', async () => {
    ok = false;
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    fireEvent.change(input(), { target: { value: '9' } });
    await act(async () => fireEvent.click(saveBtn()));
    expect(screen.getByRole('alert').textContent).toBe('Could not save the limit. Try again.');
    expect(saveBtn().disabled).toBe(false);
  });

  it('ignores a second click while saving', async () => {
    let release: (v: unknown) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((r) => (release = r)));
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    fireEvent.change(input(), { target: { value: '9' } });
    await act(async () => fireEvent.click(saveBtn()));
    expect(saveBtn().textContent).toBe('Saving…');
    fireEvent.click(saveBtn());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => release({ ok: true }));
  });

  it('is in Dutch too', () => {
    lng = 'nl';
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    expect(screen.getByText('Limiet reviewwachtrij')).toBeTruthy();
    expect(saveBtn().textContent).toBe('Limiet opslaan');
  });

  it('has no axe violations', async () => {
    render(<ReviewQueueThreshold projectId="p1" initial={null} />);
    const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id + ': ' + v.nodes[0]?.html.slice(0, 80))).toEqual([]);
  });
});
