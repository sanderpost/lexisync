// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authText } from '@/lib/auth-i18n';

let lng: 'en' | 'nl' = 'en';
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => {
      let text = authText(lng, key);
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{{${name}}}`, String(value));
        }
      }
      return text;
    },
  }),
}));

import { ImportPanel } from './import-panel';

const fetchMock = vi.fn();
beforeEach(() => {
  lng = 'en';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const parsed = {
  format: 'json-nested',
  language: 'nl',
  namespace: 'common',
  files: [
    {
      filename: 'locales/nl/common.json',
      format: 'json-nested',
      language: 'nl',
      namespace: 'common',
      entries: [{ namespace: 'common', key: 'hello', value: 'Hallo', language: 'nl' }],
      warnings: [],
    },
  ],
};

const preview = {
  counts: { new: 1, changed: 0, equal: 0, conflict: 1 },
  rows: [
    {
      namespace: 'common',
      key: 'hello',
      language: 'nl',
      value: 'Hallo',
      state: 'conflict',
      current: 'Hoi',
    },
  ],
};

function json(data: unknown, ok = true) {
  return { ok, json: async () => data };
}

describe('ImportPanel (P2-04)', () => {
  it('reads a file, previews the rows and imports with the chosen strategy', async () => {
    fetchMock
      .mockResolvedValueOnce(json(parsed))
      .mockResolvedValueOnce(json(preview))
      .mockResolvedValueOnce(json({ batchId: 'b1', written: 1, skipped: 0 }));
    render(<ImportPanel projectId="p1" canImport />);
    const input = screen.getByTestId('import-file') as HTMLInputElement;
    const file = new File(['{"hello":"Hallo"}'], 'common.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Read file' }));
    });
    expect(screen.getByText(/json-nested, language nl, namespace common/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    });
    expect(screen.getByText('1 new, 0 changed, 0 equal, 1 conflict.')).toBeTruthy();
    expect(screen.getByText('Conflict')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Draft' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    });
    const apply = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(apply).toMatchObject({ strategy: 'skip', contentStatus: 'draft' });
    expect(screen.getByText('Imported 1 rows. 0 were left as they were.')).toBeTruthy();
    fetchMock.mockResolvedValueOnce(json({ ok: true, restored: 1 }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo this import' }));
    });
    expect(fetchMock.mock.calls[3][0]).toBe('/api/projects/p1/import/b1/undo');
    expect(screen.getByText('The import was undone.')).toBeTruthy();
  });

  it('says the same steps in Dutch and tells a viewer they cannot import', () => {
    lng = 'nl';
    const { rerender } = render(<ImportPanel projectId="p1" canImport />);
    expect(screen.getByRole('heading', { name: 'Bestand importeren' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bestand lezen' })).toBeTruthy();
    rerender(<ImportPanel projectId="p1" canImport={false} />);
    expect(screen.getByText(/geen bestanden importeren/)).toBeTruthy();
  });

  it('shows the error when reading fails', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'File too large (max 20 MB).' }, false));
    render(<ImportPanel projectId="p1" canImport />);
    const input = screen.getByTestId('import-file') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['x'], 'a.json')] } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Read file' }));
    });
    expect(screen.getByRole('alert').textContent).toMatch(/20 MB/);
  });

  it('has no axe violations', async () => {
    fetchMock.mockResolvedValueOnce(json(parsed)).mockResolvedValueOnce(json(preview));
    const { container } = render(<ImportPanel projectId="p1" canImport />);
    const input = screen.getByTestId('import-file') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['{}'], 'a.json')] } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Read file' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    });
    const violations = await axe.run(container);
    expect(violations.violations).toEqual([]);
  });
});
