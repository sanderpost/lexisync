// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => authText('en', key),
  }),
}));

import { ExportPanel } from './export-panel';

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:catalog',
    revokeObjectURL: () => undefined,
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ExportPanel (P2-04)', () => {
  it('downloads a zip of the approved rows for the chosen format', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['zip']),
      headers: { get: () => 'attachment; filename="catalog.zip"' },
    });
    render(
      <ExportPanel
        projectId="p1"
        formats={['json-nested', 'po']}
        languages={[{ code: 'nl', name: 'Nederlands' }]}
        namespaces={['common']}
      />,
    );
    fireEvent.change(screen.getByTestId('export-format'), { target: { value: 'po' } });
    fireEvent.click(screen.getByTestId('export-only-approved'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/api/projects/p1/export?');
    expect(url).toContain('format=po');
    expect(url).toContain('zip=1');
    expect(url).toContain('onlyApproved=1');
    expect(url).toContain('language=nl');
    expect(url).toContain('namespace=common');
    expect(screen.getByText('Only approved')).toBeTruthy();
  });

  it('shows the error and has no axe violations on the form', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'The export is larger than 20 MB.' }),
      headers: { get: () => null },
    });
    const { container } = render(
      <ExportPanel projectId="p1" formats={['json-nested']} languages={[]} namespaces={[]} />,
    );
    const violations = await axe.run(container);
    expect(violations.violations).toEqual([]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    });
    expect(screen.getByRole('alert').textContent).toMatch(/20 MB/);
  });
});
