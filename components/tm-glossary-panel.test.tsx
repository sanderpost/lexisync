// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

import { TmGlossaryPanel } from './tm-glossary-panel';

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

const preview = {
  counts: { new: 2, duplicate: 1, conflict: 1, unmapped: 0, invalid: 0 },
  unmappedLanguages: [],
  warnings: [],
  samples: {
    new: [{ sourceTerm: 'Open', languageCode: 'nl', targetTerm: 'Openen', kind: 'preferred' }],
    duplicate: [],
    conflict: [
      {
        sourceTerm: 'Save',
        languageCode: 'nl',
        targetTerm: 'Bewaren',
        kind: 'preferred',
        existingTarget: 'Opslaan',
      },
    ],
  },
};

function json(data: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => data,
  });
}

function pickFile(testId: string, name: string, text: string) {
  const file = new File([text], name, { type: 'text/plain' });
  Object.defineProperty(file, 'text', { value: async () => text });
  fireEvent.change(screen.getByTestId(testId), { target: { files: [file] } });
}

describe('TmGlossaryPanel', () => {
  it('previews a glossary file, then imports with overwrite', async () => {
    fetchMock.mockImplementationOnce(() => json(preview));
    fetchMock.mockImplementationOnce(() => json({ ...preview, created: 2, updated: 1 }));
    render(<TmGlossaryPanel projectId="p1" canImport />);
    pickFile('glossary-file', 'g.csv', 'sourceTerm,targetTerm\nOpen,Openen');
    fireEvent.click(screen.getByTestId('glossary-preview'));
    await screen.findByTestId('glossary-preview-result');
    expect(screen.getByText(/2 new, 1 duplicate, 1 conflict/)).toBeTruthy();
    expect(screen.getByText('Stored: Opslaan')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/projects/p1/glossary-file');
    expect(JSON.parse(init.body)).toMatchObject({ mode: 'preview', conflict: 'skip' });

    fireEvent.click(screen.getByTestId('glossary-overwrite'));
    fireEvent.click(screen.getByTestId('glossary-import'));
    await screen.findByTestId('glossary-applied');
    expect(screen.getByText('Imported: 2 added, 1 updated.')).toBeTruthy();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      mode: 'import',
      conflict: 'overwrite',
    });
  });

  it('previews TMX against the tmx endpoint', async () => {
    fetchMock.mockImplementationOnce(() =>
      json({
        ...preview,
        samples: {
          new: [
            { sourceLanguage: 'en', targetLanguage: 'nl', sourceText: 'Hi', targetText: 'Hoi' },
          ],
          duplicate: [],
          conflict: [],
        },
      }),
    );
    render(<TmGlossaryPanel projectId="p1" canImport />);
    pickFile('tm-file', 'm.tmx', '<tmx/>');
    fireEvent.click(screen.getByTestId('tm-preview'));
    await screen.findByTestId('tm-preview-result');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/projects/p1/tmx');
    expect(screen.getByText('Hoi')).toBeTruthy();
  });

  it('hides the import for readers and shows the error from the server', async () => {
    fetchMock.mockImplementationOnce(() => json(preview));
    render(<TmGlossaryPanel projectId="p1" canImport={false} />);
    pickFile('glossary-file', 'g.csv', 'sourceTerm,targetTerm');
    fireEvent.click(screen.getByTestId('glossary-preview'));
    await screen.findByTestId('glossary-preview-result');
    expect(screen.queryByTestId('glossary-import')).toBeNull();
    expect(screen.getByText(/only a project manager can import/)).toBeTruthy();

    cleanup();
    fetchMock.mockImplementationOnce(() =>
      json({ error: 'The CSV header must include sourceTerm' }, 400),
    );
    render(<TmGlossaryPanel projectId="p1" canImport />);
    pickFile('glossary-file', 'g.csv', 'a,b');
    fireEvent.click(screen.getByTestId('glossary-preview'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('sourceTerm'));
  });

  it('shows Dutch copy and has no axe violations', async () => {
    lng = 'nl';
    const { container } = render(<TmGlossaryPanel projectId="p1" canImport />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Vertaalgeheugen en glossary',
    );
    const result = await axe.run(container);
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});
