'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

type Catalog = {
  project: { id: string; name: string; referenceLng: string };
  languages: string[];
  namespaces: {
    name: string;
    keys: { id: string; identifier: string; translations: Record<string, string> }[];
  }[];
};

export function CatalogEditor({ projectId }: { projectId: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState('');
  const [lang, setLang] = useState('en');
  const [version, setVersion] = useState('production');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setError('');
    const res = await fetch(`/api/catalog?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error || 'Failed to load catalog');
      return;
    }
    const data = (await res.json()) as Catalog;
    setCatalog(data);
    if (data.languages?.length) setLang(data.languages[0]);
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveCell(namespace: string, identifier: string, value: string) {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/catalog', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          namespace,
          identifier,
          languageCode: lang,
          value,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Save failed');
      setMsg('Saved');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    setBusy(true);
    setMsg('');
    setError('');
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Publish failed');
      setMsg(`Published version “${body.version}” (${body.slices} slices)`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  if (error && !catalog) {
    return (
      <div className="p-8">
        <p className="text-red-600">{error}</p>
        <Link href="/dashboard" className="text-sky-600 text-sm">
          ← Dashboard
        </Link>
      </div>
    );
  }

  if (!catalog) {
    return <div className="p-8 text-slate-500">Loading catalog…</div>;
  }

  const cdnBase = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="p-8 max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
        <div>
          <Link href="/dashboard" className="text-sm text-sky-600">
            ← Projects
          </Link>
          <h1 className="text-3xl font-bold text-slate-900 mt-2">{catalog.project.name}</h1>
          <p className="text-slate-500 text-sm font-mono mt-1">{projectId}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-xl p-4">
          <label className="text-sm">
            <span className="block text-slate-500 mb-1">Edit language</span>
            <select
              className="border border-slate-300 rounded-lg px-3 py-2"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
            >
              {catalog.languages.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-slate-500 mb-1">Publish as version</span>
            <input
              className="border border-slate-300 rounded-lg px-3 py-2 w-40"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="production"
            />
          </label>
          <button
            type="button"
            disabled={busy || !version.trim()}
            onClick={() => void publish()}
            className="bg-sky-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
          >
            Publish catalog
          </button>
        </div>
      </div>

      {(msg || error) && (
        <p className={`mb-4 text-sm ${error ? 'text-red-600' : 'text-emerald-600'}`}>{error || msg}</p>
      )}

      <div className="mb-6 p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-600">
        <p className="font-medium text-slate-800 mb-1">CDN (after publish)</p>
        <code className="break-all text-xs">
          {cdnBase}/api/cdn/{projectId}/{version || 'production'}/{lang}/
          {catalog.namespaces[0]?.name || 'common'}
        </code>
        <p className="mt-2 text-xs text-slate-500">
          Working copy is always <code className="bg-slate-200 px-1 rounded">latest</code>. Publish freezes a
          versioned snapshot apps can pin or load in realtime.
        </p>
      </div>

      {catalog.namespaces.length === 0 && (
        <p className="text-slate-500">No keys yet. Sync via CLI or enable saveMissing in your app.</p>
      )}

      {catalog.namespaces.map((ns) => (
        <section key={ns.name} className="mb-10">
          <h2 className="text-lg font-semibold text-slate-800 mb-3">
            Namespace <code className="text-sky-700">{ns.name}</code>
          </h2>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-medium">Key</th>
                  <th className="px-4 py-3 font-medium">{lang}</th>
                </tr>
              </thead>
              <tbody>
                {ns.keys.map((k) => (
                  <tr key={k.id} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-mono text-xs text-slate-600 align-top w-1/3">
                      {k.identifier}
                    </td>
                    <td className="px-4 py-2">
                      <input
                        className="w-full border border-slate-200 rounded-lg px-3 py-2"
                        defaultValue={k.translations[lang] || ''}
                        disabled={busy}
                        onBlur={(e) => {
                          const v = e.target.value;
                          if (v !== (k.translations[lang] || '')) {
                            void saveCell(ns.name, k.identifier, v);
                          }
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}