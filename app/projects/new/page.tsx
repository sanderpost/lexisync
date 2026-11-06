'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const COMMON_LANGS = [
  { code: 'en', name: 'English' },
  { code: 'nl', name: 'Dutch' },
  { code: 'de', name: 'German' },
  { code: 'fr', name: 'French' },
  { code: 'es', name: 'Spanish' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'pl', name: 'Polish' },
  { code: 'ru', name: 'Russian' },
  { code: 'ja', name: 'Japanese' },
  { code: 'zh', name: 'Chinese' },
];

export default function NewProjectPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string[]>(['en']);
  const [base, setBase] = useState('en');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const filtered = COMMON_LANGS.filter((l) =>
    l.code.includes(search.toLowerCase()) || l.name.toLowerCase().includes(search.toLowerCase()),
  );

  async function save() {
    if (!name.trim() || selected.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/org', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          baseLanguage: base,
          languages: selected.map((code) => ({ code, name: COMMON_LANGS.find((l) => l.code === code)?.name })),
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
    <div className="mx-auto w-full max-w-2xl p-4 sm:p-6 lg:p-8">
      <h1 className="mb-4 text-2xl font-bold text-slate-900">New project</h1>
      <label className="mb-4 block text-sm">
        <span className="mb-1 block text-slate-600">Name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2"
        />
      </label>
      <label className="mb-4 block text-sm">
        <span className="mb-1 block text-slate-600">Base language</span>
        <select
          value={base}
          onChange={(e) => setBase(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2"
        >
          {COMMON_LANGS.filter((l) => selected.includes(l.code)).map((l) => (
            <option key={l.code} value={l.code}>
              {l.code} — {l.name}
            </option>
          ))}
        </select>
      </label>
      <div className="mb-4">
        <span className="mb-1 block text-sm text-slate-600">Languages</span>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search languages…"
          className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {filtered.map((l) => (
            <label key={l.code} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={selected.includes(l.code)}
                onChange={() =>
                  setSelected((prev) =>
                    prev.includes(l.code) ? prev.filter((c) => c !== l.code) : [...prev, l.code],
                  )
                }
              />
              {l.code} — {l.name}
            </label>
          ))}
        </div>
      </div>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || !name.trim() || selected.length === 0}
          onClick={() => void save()}
          className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => router.push('/projects')}
          className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}