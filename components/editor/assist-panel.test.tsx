// @vitest-environment jsdom
/** ED-9: Assist tab — suggestions, diff, glossary, accept by click, caching. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/catalog-editor', () => ({ CatalogEditor: () => null }));
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 50,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, i) => ({ index: i, start: i * 50, size: 50, key: i })),
    scrollToIndex: () => {},
    measureElement: () => {},
  }),
}));

import { cmKey, cmView, polyfillLayout } from './cm-test-helpers';
import { AssistPanel } from './assist-panel';
import { EditorShell } from './editor-shell';

polyfillLayout();

const CATALOG = {
  project: { id: 'p1', name: 'App', referenceLng: 'en' },
  languages: ['en', 'nl'].map((code) => ({ code, name: code, isSource: code === 'en' })),
  namespaces: [
    {
      name: 'a',
      keys: [
        { id: 'k1', identifier: 'save', translations: { en: 'Save the file', nl: 'Opslaan' } },
        { id: 'k2', identifier: 'open', translations: { en: 'Open', nl: '' } },
      ],
    },
  ],
  namespaceSummary: [{ name: 'a', keyCount: 2 }],
  page: { limit: 100, nextCursor: null, total: 2 },
};
const ASSIST = (keyId: string) => ({
  keyId,
  lng: 'nl',
  source: 'Save the file',
  fuzzyAvailable: false,
  suggestions: [
    {
      n: 1,
      kind: 'tm',
      text: 'Dit bestand opslaan',
      score: 71,
      diff: [
        { op: 'eq', text: 'Save ' },
        { op: 'del', text: 'this' },
        { op: 'ins', text: 'the' },
      ],
      pick: { kind: 'tm', entryId: 'fz', match: 'fuzzy', score: 71 },
    },
    {
      n: 2,
      kind: 'glossary',
      text: 'bestand',
      score: 0,
      ref: 'file',
      pick: { kind: 'glossary', termId: 'g1' },
    },
  ],
  glossary: [
    {
      id: 'g1',
      sourceTerm: 'file',
      targetTerm: 'bestand',
      kind: 'required',
      caseSensitive: false,
      languageCode: null,
    },
    {
      id: 'g2',
      sourceTerm: 'Save',
      targetTerm: null,
      kind: 'forbidden',
      caseSensitive: false,
      languageCode: null,
    },
    {
      id: 'g3',
      sourceTerm: 'the',
      targetTerm: 'de',
      kind: 'preferred',
      caseSensitive: false,
      languageCode: null,
    },
  ],
});

let assistCalls = 0;
let aiEnabled = false;
let aiReplies: (number | 'throw')[] = [];
let assistStatus = 200;
let patches: any[] = [];
beforeEach(() => {
  assistCalls = 0;
  aiEnabled = false;
  aiReplies = [];
  assistStatus = 200;
  patches = [];
  window.localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        patches.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ currentRevisionId: 'r2', changed: true }));
      }
      if (String(url).endsWith('/assist/ai')) {
        const r = aiReplies.shift() ?? 200;
        if (r === 'throw') throw new Error('offline');
        return new Response(
          JSON.stringify({
            suggestion: {
              kind: 'ai',
              text: 'Opslaan',
              score: 0,
              findings: [
                {
                  code: 'placeholder_mismatch',
                  severity: 'error',
                  params: { missing: ['{{n}}'] },
                },
              ],
              pick: { kind: 'ai', model: 'm' },
            },
          }),
          { status: r },
        );
      }
      if (String(url).includes('/assist?')) {
        assistCalls++;
        const keyId = new URL(String(url), 'http://x').searchParams.get('keyId')!;
        return new Response(JSON.stringify({ ...ASSIST(keyId), aiEnabled }), {
          status: assistStatus,
        });
      }
      if (String(url).startsWith('/api/catalog/status')) return new Response('{}');
      return new Response(JSON.stringify(CATALOG));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (k: string, l: string) =>
  document.querySelector<HTMLElement>(`[data-row-id="c:${k}:${l}"]`)!;
async function mount() {
  window.history.replaceState(null, '', '/projects/p1');
  render(<EditorShell projectId="p1" userId="u1" />);
  await screen.findByTestId('language-grid');
  fireEvent.click(screen.getByRole('tab', { name: 'Assist' }));
}

describe('ED-9 Assist panel in the editor', () => {
  it('shows numbered suggestions, the diff, glossary and the no-fuzzy note; click accepts', async () => {
    await mount();
    expect(screen.getByText('Focus een vertaling om voorstellen te zien.')).toBeTruthy();
    act(() => row('k1', 'en').focus());
    expect(screen.getByText('Assist is er voor doeltalen. Focus een vertaling.')).toBeTruthy();
    act(() => row('k1', 'nl').focus());
    const panel = await screen.findByTestId('assist-panel');
    const items = within(panel).getAllByTestId('assist-suggestion');
    expect(items.map((b) => b.textContent)).toEqual([
      expect.stringContaining('1TM 71%Dit bestand opslaan'),
      expect.stringContaining('2Glossary: filebestand'),
    ]);
    expect(within(panel).getByTestId('assist-diff').innerHTML).toContain('<del');
    expect(screen.getByTestId('assist-no-fuzzy')).toBeTruthy();
    expect(screen.getByTestId('assist-glossary').textContent).toContain('verboden');
    expect(screen.getByTestId('assist-glossary').textContent).toContain('(verplicht)');
    expect(screen.getByTestId('assist-glossary').textContent).toContain('(voorkeur)');
    fireEvent.click(items[0]);
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('Dit bestand opslaan');
    // A glossary term goes in at the cursor of the open editor.
    fireEvent.click(
      within(screen.getByTestId('assist-panel')).getAllByTestId('assist-suggestion')[1],
    );
    expect(view.state.doc.toString()).toBe('Dit bestand opslaanbestand');
    await cmKey('Escape');
    expect(patches).toEqual([]);
  });

  it('a glossary term on a closed row opens the editor with the term appended', async () => {
    await mount();
    act(() => row('k1', 'nl').focus());
    await screen.findByTestId('assist-panel');
    fireEvent.click(screen.getAllByTestId('assist-suggestion')[1]);
    const view = await cmView();
    expect(view.state.doc.toString()).toBe('Opslaan bestand');
    await cmKey('Enter');
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0].assist).toEqual({ kind: 'glossary', termId: 'g1' });
  });

  it('caches per cell and shows an error state', async () => {
    await mount();
    act(() => row('k1', 'nl').focus());
    await screen.findByTestId('assist-panel');
    act(() => row('k2', 'nl').focus());
    await waitFor(() => expect(assistCalls).toBe(2));
    act(() => row('k1', 'nl').focus());
    await screen.findByTestId('assist-panel');
    expect(assistCalls).toBe(2);
    assistStatus = 500;
    cleanup();
    await mount();
    act(() => row('k2', 'nl').focus());
    await screen.findByText('Voorstellen laden mislukt.');
  });
});

describe('ED-10 AI suggestion in Assist', () => {
  it('hidden when AI is off; A then says it is unavailable', async () => {
    await mount();
    act(() => row('k1', 'nl').focus());
    await screen.findByTestId('assist-panel');
    expect(screen.queryByTestId('assist-ai')).toBeNull();
    fireEvent.keyDown(row('k1', 'nl'), { key: 'a' });
    expect(screen.getByTestId('editor-statusbar').textContent).toContain(
      'AI is hier niet beschikbaar.',
    );
  });

  it('button asks once per click, shows errors and the suggestion with its findings', async () => {
    aiEnabled = true;
    aiReplies = [403, 429, 500, 'throw', 200];
    await mount();
    act(() => row('k1', 'nl').focus());
    const btn = await screen.findByTestId('assist-ai');
    const expectError = async (t: string) => {
      fireEvent.click(screen.getByTestId('assist-ai'));
      await waitFor(() => expect(screen.getByTestId('assist-ai-error').textContent).toBe(t));
    };
    await expectError('AI staat uit in de platforminstellingen.');
    await expectError('Te veel AI-verzoeken. Probeer het over een minuut opnieuw.');
    await expectError('AI-voorstel ophalen mislukt.');
    await expectError('AI-voorstel ophalen mislukt.');
    fireEvent.click(btn);
    await waitFor(() =>
      expect(screen.getAllByTestId('assist-suggestion').map((b) => b.dataset.kind)).toEqual([
        'tm',
        'ai',
        'glossary',
      ]),
    );
    expect(
      screen.getByText('✗ Plaatshouders wijken af van de bron (ontbreekt: {{n}})'),
    ).toBeTruthy();
    expect(screen.getByTestId('editor-statusbar').textContent).toContain(
      'AI-voorstel staat in Assist als 2 (Alt+2).',
    );
    // The AI text equals the current value: accepting it still opens the editor, nothing saved.
    fireEvent.click(screen.getAllByTestId('assist-suggestion')[1]);
    expect((await cmView()).state.doc.toString()).toBe('Opslaan');
    expect(patches).toEqual([]);
  });
});

describe('AssistPanel', () => {
  it('loading, empty list and findings', () => {
    const { rerender } = render(
      <AssistPanel data={null} loading error={false} isSource={false} onAccept={() => {}} />,
    );
    expect(screen.getByText('Voorstellen laden…')).toBeTruthy();
    rerender(
      <AssistPanel
        data={{ ...ASSIST('k'), suggestions: [], glossary: [], fuzzyAvailable: true } as any}
        loading={false}
        error={false}
        isSource={false}
        onAccept={() => {}}
      />,
    );
    expect(screen.getByText('Geen voorstellen voor deze tekst.')).toBeTruthy();
    expect(screen.queryByTestId('assist-no-fuzzy')).toBeNull();
    rerender(
      <AssistPanel
        data={
          {
            ...ASSIST('k'),
            glossary: [],
            suggestions: [
              {
                n: null,
                kind: 'ai',
                text: 'x',
                score: 0,
                pick: { kind: 'ai' },
                findings: [
                  { code: 'invalid_message_syntax', severity: 'error' },
                  { code: 'double_space', severity: 'warning' },
                ],
              },
            ],
          } as any
        }
        loading={false}
        error={false}
        isSource={false}
        onAccept={() => {}}
      />,
    );
    expect(screen.getByText('✗ Accolades of haken zijn niet in balans')).toBeTruthy();
    expect(screen.getByText('! Dubbele spatie')).toBeTruthy();
  });
});
