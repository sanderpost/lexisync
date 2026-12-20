// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      authText('en', key).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(opts?.[k] ?? '')),
    i18n: { language: 'en', exists: (key: string) => authText('en', key) !== key },
  }),
}));

import { MembersPanel } from './members-panel';

const member = (userId: string, role: string) => ({
  userId,
  name: userId,
  email: userId + '@lexisync.app',
  role,
  languages: [],
  lastActiveAt: null,
});

function stub(members: ReturnType<typeof member>[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        me: { userId: 'me', role: 'owner' },
        canManage: true,
        smtp: false,
        limit: null,
        invitations: [],
        members,
      }),
    })),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sole owner guard in the members panel', () => {
  it('disables the role select and hides Remove for the only owner, with a hint', async () => {
    stub([member('me', 'owner'), member('other', 'viewer')]);
    render(<MembersPanel />);
    await act(async () => {});
    const selects = screen.getAllByTestId('member-role') as HTMLSelectElement[];
    expect(selects[0].disabled).toBe(true);
    expect(selects[0].title).toBe(authText('en', 'members.lastOwnerHint'));
    expect(selects[1].disabled).toBe(false);
    expect(screen.getAllByTestId('member-remove')).toHaveLength(1);
    const hint = screen.getByTestId('member-last-owner-hint');
    expect(hint.textContent).toBe(authText('en', 'members.lastOwnerHint'));
    expect(selects[0].getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('keeps role and Remove enabled when there is more than one owner', async () => {
    stub([member('me', 'owner'), member('other', 'owner')]);
    render(<MembersPanel />);
    await act(async () => {});
    const selects = screen.getAllByTestId('member-role') as HTMLSelectElement[];
    expect(selects.every((s) => !s.disabled)).toBe(true);
    expect(screen.getAllByTestId('member-remove')).toHaveLength(2);
    expect(screen.queryByTestId('member-last-owner-hint')).toBeNull();
  });

  it('keeps email addresses on one line', async () => {
    stub([member('admin', 'owner')]);
    render(<MembersPanel />);
    await act(async () => {});
    const cell = screen.getByText('admin@lexisync.app');
    expect(cell.className).toContain('whitespace-nowrap');
    expect(cell.className).not.toContain('break-all');
  });

  it('has an NL translation for the hint', () => {
    expect(authText('nl', 'members.lastOwnerHint')).not.toBe('members.lastOwnerHint');
    expect(authText('nl', 'members.lastOwnerHint')).not.toBe(
      authText('en', 'members.lastOwnerHint'),
    );
  });
});
