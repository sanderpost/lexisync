'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardShell } from '@/components/dashboard-shell';
import { LANGUAGES_SORTED } from '@/lib/languages';

export default function NewProjectPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [base, setBase] = useState('en');
  const [baseQuery, setBaseQuery] = useState('');
  const [baseOpen, setBaseOpen] = useState(false);
  const [targets, setTargets] = useState<string[]>([]);
  const [targetQuery, setTargetQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const baseLang = LANGUAGES_SORTED.find((l) => l.code === base);
  const filteredBase = useMemo(
    () =>
      LANGUAGES_SORTED.filter(
        (l) =>
          l.code.toLowerCase().includes(baseQuery.toLowerCase()) ||
          l.name.toLowerCase().includes(baseQuery.toLowerCase()) ||
          l.nativeName.toLowerCase().includes(baseQuery.toLowerCase()),
      ).slice(0, 50),
    [baseQuery],
  );

  const filteredTargets = useMemo(
    () =>
      LANGUAGES_SORTED.filter(
        (l) =>
          l.code !== base &&
          !targets.includes(l.code) &&
          (l.code.toLowerCase().includes(targetQuery.toLowerCase()) ||
            l.name.toLowerCase().includes(targetQuery.toLowerCase()) ||
            l.nativeName.toLowerCase().includes(targetQuery.toLowerCase())),
      ).slice(0, 50),
    [targetQuery, base, targets],
  );

  async function save() {
    if (!name.trim() || !base || targets.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/org', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          baseLanguage: base,
          languages: [
            { code: base, name: baseLang?.name },
            ...targets.map((code) => ({ code, name: LANGUAGES_SORTED.find((l) => l.code === code)?.name })),
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      router.push(`/projects/${data.id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
      setBusy(false);
    }
  }

  return (
    <DashboardShell orgName="" plan="pro" commandPaletteSlot={null} readinessBadgeSlot={null}>
      <div data-testid="create-project-page" className="mx-auto max-w-2xl px-6 py-8">
        <p className="mb-2 text-sm text-slate-500">Projects / New project</p>
        <h1 className="mb-2 text-2xl font-semibold text-slate-900">Create a project</h1>
        <p className="mb-6 text-sm text-slate-500">
          Set up a project, pick your base language and target languages. You can change these later.
        </p>

        <label className="mb-4 block text-sm">
          <span className="mb-1 block text-slate-600">Project name</span>
          <input
            data-testid="project-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            autoFocus
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>

        <div className="mb-4">
          <span className="mb-1 block text-sm text-slate-600">Base language</span>
          <div className="relative">
            <input
              data-testid="base-language-combobox"
              role="combobox"
              aria-expanded={baseOpen}
              value={baseOpen ? baseQuery : `${base} — ${baseLang?.name || ''}`}
              onFocus={() => { setBaseOpen(true); setBaseQuery(''); }}
              onChange={(e) => { setBaseQuery(e.target.value); setBaseOpen(true); }}
              onBlur={() => setTimeout(() => setBaseOpen(false), 150)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            {baseOpen && (
              <div className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow">
                {filteredBase.map((l) => (
                  <button
                    key={l.code}
                    data-testid="base-language-option"
                    type="button"
                    onMouseDown={() => { setBase(l.code); setBaseOpen(false); if (targets.includes(l.code)) setTargets((p) => p.filter((c) => c !== l.code)); }}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                  >
                    {l.code} — {l.name} ({l.nativeName})
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">The language your source copy is written in. Can be changed later.</p>
        </div>

        <div className="mb-4">
          <span className="mb-1 block text-sm text-slate-600">Target languages</span>
          <div className="mb-2 flex flex-wrap gap-2">
            {targets.map((code) => {
              const lang = LANGUAGES_SORTED.find((l) => l.code === code);
              return (
                <span key={code} data-testid="target-tag" className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm">
                  {code} — {lang?.name}
                  <button
                    data-testid="target-tag-remove"
                    type="button"
                    aria-label={`Remove ${lang?.name}`}
                    onClick={() => setTargets((prev) => prev.filter((c) => c !== code))}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
          <input
            data-testid="target-language-input"
            value={targetQuery}
            onChange={(e) => setTargetQuery(e.target.value)}
            placeholder="Search languages…"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          {targetQuery && (
            <div className="mt-1 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white shadow">
              {filteredTargets.map((l) => (
                <button
                  key={l.code}
                  data-testid="target-language-option"
                  type="button"
                  onClick={() => {
                    setTargets((prev) => (prev.includes(l.code) ? prev : [...prev, l.code]));
                    setTargetQuery('');
                  }}
                  className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                >
                  {l.code} — {l.name} ({l.nativeName})
                </button>
              ))}
            </div>
          )}
          <p className="mt-1 text-xs text-slate-500">
            {targets.length} selected
            {targets.length > 20 ? ' — Many languages — consider adding later' : ''}
          </p>
          {targets.length > 0 && (
            <button type="button" onClick={() => setTargets([])} className="text-xs text-sky-600">
              Clear all
            </button>
          )}
        </div>

        {error && (
          <p data-testid="create-project-error" role="alert" className="mb-3 text-sm text-rose-600">
            {error}
          </p>
        )}

        <div className="flex gap-2">
          <button
            data-testid="create-project-submit"
            type="button"
            disabled={busy || !name.trim() || !base || targets.length === 0}
            onClick={() => void save()}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Creating…' : 'Create project'}
          </button>
          <button
            data-testid="create-project-cancel"
            type="button"
            onClick={() => router.push('/dashboard')}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600"
          >
            Cancel
          </button>
        </div>
      </div>
    </DashboardShell>
  );
}