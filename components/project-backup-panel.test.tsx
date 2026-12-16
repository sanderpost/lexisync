// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => authText('en', key),
  }),
}));

import { ProjectBackupPanel } from './project-backup-panel';

const fetchMock = vi.fn();
const click = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  click.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:backup',
    revokeObjectURL: () => undefined,
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(click);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ProjectBackupPanel (P2-13)', () => {
  it('downloads the backup zip', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['zip']),
      headers: { get: () => 'attachment; filename="lexisync-backup-shop-2026-12-16.zip"' },
    });
    render(<ProjectBackupPanel projectId="p1" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download backup' }));
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p1/backup');
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('shows the server error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'The project is larger than a backup can hold.' }),
    });
    render(<ProjectBackupPanel projectId="p1" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download backup' }));
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'The project is larger than a backup can hold.',
    );
  });
});
