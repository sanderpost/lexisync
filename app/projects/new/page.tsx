'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardShell } from '@/components/dashboard-shell';
import { LANGUAGES_SORTED } from '@/lib/languages';
import { LanguageMultiSelect } from '@/components/language-multiselect';
import { ProjectRestorePanel } from '@/components/project-restore-panel';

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
            ...targets.map((code) => ({
              code,
              name: LANGUAGES_SORTED.find((l) => l.code === code)?.name,
            })),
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
    <DashboardShell orgName="" commandPaletteSlot={null} readinessBadgeSlot={null}>
      <div data-testid="create-project-page" className="w-full max-w-3xl p-4 sm:p-6">
        <p className="mb-2 text-sm text-lx-ink-muted">Projects / New project</p>
        <section
          data-testid="create-project-card"
          aria-labelledby="create-project-title"
          className="rounded-xl border border-lx-line bg-white p-4 shadow-sm dark:bg-lx-surface sm:p-6"
        >
          <h1 id="create-project-title" className="mb-1 text-lg font-semibold text-lx-ink">
            Create a project
          </h1>
          <p className="mb-6 text-sm text-lx-ink-muted">
            Set up a project, pick your base language and target languages. You can change these
            later.
          </p>

          <label className="mb-4 block text-sm">
            <span className="mb-1 block font-medium text-lx-ink">Project name</span>
            <input
              data-testid="project-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoFocus
              className="w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
            />
          </label>

          <div className="mb-4">
            <span className="mb-1 block text-sm font-medium text-lx-ink">Base language</span>
            <div className="relative">
              <input
                data-testid="base-language-combobox"
                role="combobox"
                aria-expanded={baseOpen}
                value={baseOpen ? baseQuery : `${base} — ${baseLang?.name || ''}`}
                onFocus={() => {
                  setBaseOpen(true);
                  setBaseQuery('');
                }}
                onChange={(e) => {
                  setBaseQuery(e.target.value);
                  setBaseOpen(true);
                }}
                onBlur={() => setTimeout(() => setBaseOpen(false), 150)}
                className="w-full rounded-lg border border-lx-line-strong bg-white px-3 py-2 text-lx-ink focus:border-lx-accent focus:outline-none focus:ring-2 focus:ring-lx-accent/30 dark:bg-lx-surface-subtle"
              />
              {baseOpen && (
                <div className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-lx-line bg-white shadow-lg dark:bg-lx-surface">
                  {filteredBase.map((l) => (
                    <button
                      key={l.code}
                      data-testid="base-language-option"
                      type="button"
                      onMouseDown={() => {
                        setBase(l.code);
                        setBaseOpen(false);
                        if (targets.includes(l.code))
                          setTargets((p) => p.filter((c) => c !== l.code));
                      }}
                      className="block w-full px-3 py-2 text-left text-sm text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                    >
                      {l.code} — {l.name} ({l.nativeName})
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="mt-1 text-xs text-lx-ink-muted">
              The language your source copy is written in. Can be changed later.
            </p>
          </div>

          <div className="mb-4">
            <span className="mb-1 block text-sm font-medium text-lx-ink">Target languages</span>
            <LanguageMultiSelect
              value={targets}
              onChange={setTargets}
              exclude={[base]}
              placeholder="Search languages…"
            />
          </div>

          {error && (
            <p
              data-testid="create-project-error"
              role="alert"
              className="mb-3 text-sm text-rose-600 dark:text-rose-400"
            >
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              data-testid="create-project-submit"
              type="button"
              disabled={busy || !name.trim() || !base || targets.length === 0}
              onClick={() => void save()}
              className="rounded-lg bg-lx-accent px-4 py-2 text-sm font-semibold text-lx-accent-ink disabled:opacity-50"
            >
              {busy ? 'Creating…' : 'Create project'}
            </button>
            <button
              data-testid="create-project-cancel"
              type="button"
              onClick={() => router.push('/dashboard')}
              className="rounded-lg border border-lx-line px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-lx-surface-hover"
            >
              Cancel
            </button>
          </div>
        </section>
        <ProjectRestorePanel />
      </div>
    </DashboardShell>
  );
}
