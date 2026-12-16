// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => {
      let text = authText('en', key);
      for (const [name, value] of Object.entries(vars ?? {})) {
        text = text.replaceAll(`{{${name}}}`, String(value));
      }
      return text;
    },
  }),
}));

import { ProjectRestorePanel } from './project-restore-panel';

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function choose() {
  const file = new File(['zip'], 'backup.zip', { type: 'application/zip' });
  fireEvent.change(screen.getByTestId('project-restore-file'), { target: { files: [file] } });
  return file;
}

describe('ProjectRestorePanel (P2-13)', () => {
  it('uploads the zip and links to the new project', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        projectId: 'p-new',
        name: 'Shop',
        counts: { keys: 3, translations: 6, screenshots: 1 },
        warnings: ['Translation memory in languages the project does not have was left out: fr.'],
      }),
    });
    render(<ProjectRestorePanel />);
    const button = screen.getByRole('button', { name: 'Restore as new project' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    const file = choose();
    fireEvent.change(screen.getByLabelText('Name of the new project', { exact: false }), {
      target: { value: 'Shop copy' },
    });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/restore?name=Shop%20copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: file,
    });
    expect(screen.getByRole('status').textContent).toContain(
      'Restored “Shop”: 3 keys, 6 translations, 1 screenshots.',
    );
    expect(screen.getByRole('status').textContent).toContain('fr.');
    expect(screen.getByRole('link', { name: 'Open the project' }).getAttribute('href')).toBe(
      '/projects/p-new',
    );
  });

  it('shows the server error, and a plain message when not allowed', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ error: 'This backup uses schema version 2.' }),
    });
    render(<ProjectRestorePanel />);
    choose();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Restore as new project' }));
    });
    expect(screen.getByRole('alert').textContent).toBe('This backup uses schema version 2.');
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({}) });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Restore as new project' }));
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'Only a manager, admin or owner can restore a backup.',
    );
  });
});
