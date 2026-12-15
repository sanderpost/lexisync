// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '@/lib/editor-v2/i18n/en';
import { nl } from '@/lib/editor-v2/i18n/nl';

let copy: Record<string, unknown> = en;
vi.mock('./use-editor-t', () => ({
  useEditorT: () => (key: string, opts?: Record<string, string | number>) => {
    const parts = key.split('.');
    let cur: unknown = copy;
    for (const p of parts) cur = (cur as Record<string, unknown>)[p];
    return String(cur).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? ''));
  },
}));

import { RejectReasonDialog } from './reject-reason-dialog';

afterEach(() => cleanup());

describe('RejectReasonDialog (P2-05)', () => {
  it('requires a reason, then submits the trimmed text', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<RejectReasonDialog lang="nl" onCancel={onCancel} onConfirm={onConfirm} />);
    expect(screen.getByRole('dialog', { name: 'Reject nl' })).toBeTruthy();
    const submit = screen.getByTestId('reject-reason-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('reject-reason-input'), { target: { value: '   ' } });
    expect(submit.disabled).toBe(true);
    fireEvent.click(submit);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('reject-reason-input'), {
      target: { value: '  Wrong term  ' },
    });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledWith('Wrong term');
    fireEvent.keyDown(screen.getByTestId('reject-reason'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalled();
  });

  it('is in Dutch too', () => {
    copy = nl;
    render(<RejectReasonDialog lang="de" onCancel={() => {}} onConfirm={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'de afkeuren' })).toBeTruthy();
    expect(screen.getByText('Een reden is verplicht.')).toBeTruthy();
    expect(screen.getByTestId('reject-reason-submit').textContent).toBe('Afkeuren');
    copy = en as unknown as Record<string, unknown>;
  });

  it('has no axe violations', async () => {
    render(<RejectReasonDialog lang="nl" onCancel={() => {}} onConfirm={() => {}} />);
    const r = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
});
