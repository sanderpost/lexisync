'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

type Lang = { code: string; name: string; isSource?: boolean };

type Catalog = {
  project: { id: string; name: string; referenceLng: string };
  languages: Lang[];
  namespaces: {
    name: string;
    keys: { id: string; identifier: string; translations: Record<string, string> }[];
  }[];
};

type Insights = {
  cdn: {
    days: number;
    totalHits: number;
    versions: { version: string; hits: number; days: { day: string; hits: number }[] }[];
  };
  audit: {
    id: string;
    version: string;
    userId?: string | null;
    userEmail: string | null;
    userName: string | null;
    source: string;
    languages: string[];
    namespaces: string[];
    slices: number;
    createdAt: string;
  }[];
};

export function CatalogEditor({ projectId }: { projectId: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState('production');
  const [visibleLangs, setVisibleLangs] = useState<string[]>([]);
  const [newLangCode, setNewLangCode] = useState('');
  const [newLangName, setNewLangName] = useState('');
  const [tab, setTab] = useState<'editor' | 'stats'>('editor');
  const [aiTarget, setAiTarget] = useState('');
  const [aiStatus, setAiStatus] = useState<{
    enabled: boolean;
    dirty: number;
    cooldownMs: number;
    plan?: string;
  } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [lastPublish, setLastPublish] = useState<{
    version?: string;
    slices?: number;
    blobOk?: boolean;
    languages?: string[];
    namespaces?: string[];
    sampleUrls?: { tag: string; hash: string; language: string; namespace: string }[];
    languagesUrl?: string;
    publishedAt?: string;
    error?: string;
  } | null>(null);

  const load = useCallback(async () => {
    setError('');
    const res = await fetch(`/api/catalog?projectId=${encodeURIComponent(projectId)}`);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error || 'Failed to load catalog');
      return;
    }
    const data = (await res.json()) as Catalog;
    setCatalog(data);
    setVisibleLangs((prev) => {
      if (prev.length) {
        // keep selection but drop removed
        const codes = new Set(data.languages.map((l) => l.code));
        const kept = prev.filter((c) => codes.has(c));
        if (kept.length) return kept;
      }
      const ref = data.project.referenceLng || data.languages[0]?.code || 'en';
      const others = data.languages.map((l) => l.code).filter((c) => c !== ref);
      // Show source + first other (e.g. en + nl) so NL is obvious
      return others.length ? [ref, others[0]] : [ref];
    });
  }, [projectId]);

  const loadInsights = useCallback(async () => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/insights?days=30`);
    if (!res.ok) return;
    setInsights((await res.json()) as Insights);
  }, [projectId]);

  useEffect(() => {
    void load();
    void loadInsights();
  }, [load, loadInsights]);

  const refLang = catalog?.project.referenceLng || 'en';

  // Default AI target = first non-source visible language
  useEffect(() => {
    if (!catalog) return;
    if (aiTarget && catalog.languages.some((l) => l.code === aiTarget)) return;
    const pick =
      catalog.languages.find((l) => l.code !== refLang)?.code ||
      catalog.languages[0]?.code ||
      '';
    setAiTarget(pick === refLang ? '' : pick);
  }, [catalog, refLang, aiTarget]);

  const refreshAiStatus = useCallback(async () => {
    if (!aiTarget || aiTarget === refLang) {
      setAiStatus(null);
      return;
    }
    const res = await fetch(
      `/api/ai/translate?projectId=${encodeURIComponent(projectId)}&language=${encodeURIComponent(aiTarget)}`
    );
    if (!res.ok) return;
    const data = await res.json();
    setAiStatus({
      enabled: !!data.enabled,
      dirty: data.dirty ?? 0,
      cooldownMs: data.cooldownMs ?? 0,
      plan: data.plan,
    });
    setCooldownLeft(data.cooldownMs ?? 0);
  }, [projectId, aiTarget, refLang]);

  useEffect(() => {
    void refreshAiStatus();
  }, [refreshAiStatus]);

  // Tick cooldown bar
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const t = window.setInterval(() => {
      setCooldownLeft((ms) => {
        const next = Math.max(0, ms - 250);
        if (next === 0) void refreshAiStatus();
        return next;
      });
    }, 250);
    return () => window.clearInterval(t);
  }, [cooldownLeft > 0, refreshAiStatus]);

  async function saveCell(namespace: string, identifier: string, languageCode: string, value: string) {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/catalog', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, namespace, identifier, languageCode, value }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Save failed');
      setMsg(`Saved ${identifier} (${languageCode})`);
      // Optimistic local update
      setCatalog((c) => {
        if (!c) return c;
        return {
          ...c,
          namespaces: c.namespaces.map((ns) =>
            ns.name !== namespace
              ? ns
              : {
                  ...ns,
                  keys: ns.keys.map((k) =>
                    k.identifier !== identifier
                      ? k
                      : { ...k, translations: { ...k.translations, [languageCode]: value } }
                  ),
                }
          ),
        };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function addLanguage() {
    const code = newLangCode.trim().toLowerCase();
    if (!code) return;
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const res = await fetch('/api/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          code,
          name: newLangName.trim() || code,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Add language failed');
      setMsg(`Language “${code}” added — fill the new column, then Publish catalog`);
      setNewLangCode('');
      setNewLangName('');
      await load();
      setVisibleLangs((prev) => (prev.includes(code) ? prev : [...prev, code]));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Add language failed');
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    const v = version.trim();
    if (!v) return;
    if (v === 'latest') {
      setError('“latest” is reserved for the working copy — pick production or a version tag');
      return;
    }
    const ok = window.confirm(
      `Publish full catalog as “${v}”?\n\n` +
        `• All namespaces × all languages\n` +
        `• Uploads to CDN (Vercel Blob)\n` +
        `• Floating tag is live immediately (max-age=0)\n` +
        `• Overwrites previous “${v}” if it exists`
    );
    if (!ok) return;

    setBusy(true);
    setMsg('');
    setError('');
    setLastPublish(null);
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version: v }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Publish failed');
      setLastPublish(body);
      setMsg(
        body.blobOk === false
          ? `Published “${body.version}” to DB but CDN blob upload had issues: ${body.error || 'unknown'}`
          : `Live now: “${body.version}” — ${body.languages?.length || 0} languages × ${body.namespaces?.length || 0} namespaces (${body.slices} CDN slices)`
      );
      await loadInsights();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Publish failed');
    } finally {
      setBusy(false);
    }
  }

  async function runAiTranslate() {
    if (!aiTarget || aiTarget === refLang) return;
    setAiBusy(true);
    setError('');
    setMsg('');
    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, languageCode: aiTarget }),
      });
      const body = await res.json();
      if (!res.ok) {
        if (body.cooldownMs) setCooldownLeft(body.cooldownMs);
        throw new Error(body.error || 'AI translate failed');
      }
      setMsg(
        `AI translated ${body.translated} key(s) → ${aiTarget}` +
          (body.remainingDirty ? ` (${body.remainingDirty} still dirty — run again after cooldown)` : '')
      );
      setCooldownLeft(body.cooldownMs || 60_000);
      setAiStatus((s) =>
        s
          ? { ...s, dirty: body.remainingDirty ?? 0, cooldownMs: body.cooldownMs || 60_000 }
          : s
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI translate failed');
    } finally {
      setAiBusy(false);
    }
  }

  const cooldownTotal = 60_000;
  const cooldownPct =
    cooldownLeft > 0 ? Math.min(100, Math.round((cooldownLeft / cooldownTotal) * 100)) : 0;
  const aiCanRun =
    !!aiStatus?.enabled &&
    !!aiTarget &&
    aiTarget !== refLang &&
    (aiStatus.dirty || 0) > 0 &&
    cooldownLeft <= 0 &&
    !aiBusy &&
    !busy;

  function toggleLangColumn(code: string) {
    setVisibleLangs((prev) => {
      if (prev.includes(code)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== code);
      }
      return [...prev, code];
    });
  }

  const cdnBase = typeof window !== 'undefined' ? window.location.origin : '';

  const sortedVisible = useMemo(() => {
    if (!catalog) return visibleLangs;
    const codes = catalog.languages.map((l) => l.code);
    return [...visibleLangs].sort((a, b) => {
      if (a === refLang) return -1;
      if (b === refLang) return 1;
      return codes.indexOf(a) - codes.indexOf(b);
    });
  }, [visibleLangs, catalog, refLang]);

  if (error && !catalog) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <p className="text-red-600">{error}</p>
        <Link href="/dashboard" className="text-sky-600 text-sm">
          ← Dashboard
        </Link>
      </div>
    );
  }

  if (!catalog) {
    return <div className="p-4 sm:p-6 lg:p-8 text-slate-500">Loading catalog…</div>;
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <Link href="/dashboard" className="text-sm text-sky-600">
            ← Projects
          </Link>
          <h1 className="text-3xl font-bold text-slate-900 mt-2">{catalog.project.name}</h1>
          <p className="text-slate-500 text-sm font-mono mt-1">{projectId}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-xl p-4">
          <label className="text-sm">
            <span className="block text-slate-500 mb-1">Publish as version</span>
            <input
              className="border border-slate-300 rounded-lg px-3 py-2 w-40 font-mono text-sm"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="production"
              list="version-suggestions"
            />
            <datalist id="version-suggestions">
              <option value="production" />
              <option value="staging" />
            </datalist>
          </label>
          <button
            type="button"
            disabled={busy || !version.trim()}
            onClick={() => void publish()}
            className="bg-sky-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
            title="Snapshots the entire working copy to CDN (all languages & namespaces)"
          >
            {busy ? 'Publishing…' : 'Publish to CDN'}
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500 mb-4 max-w-3xl">
        <strong className="text-slate-700">Publish</strong> freezes the <em>full catalog</em> to{' '}
        <strong>Vercel Blob CDN</strong>. Floating tags (e.g. <code className="bg-slate-100 px-1 rounded">production</code>)
        are served with <code className="bg-slate-100 px-1 rounded">max-age=0, must-revalidate</code> so a new push is
        visible immediately. Optional content-hash URLs stay cached for 1 year.
      </p>

      {lastPublish && (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <p className="font-semibold text-emerald-900">
              ✓ CDN live — version <code className="font-mono">{lastPublish.version}</code>
              {lastPublish.publishedAt ? (
                <span className="font-normal text-emerald-800/80 ml-2 text-xs">
                  {new Date(lastPublish.publishedAt).toLocaleString()}
                </span>
              ) : null}
            </p>
            {lastPublish.blobOk === false && (
              <span className="text-xs font-medium text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                Blob warning
              </span>
            )}
          </div>
          <p className="text-emerald-900/80 text-xs mb-3">
            {lastPublish.slices} slices · {(lastPublish.languages || []).join(', ')} · ns:{' '}
            {(lastPublish.namespaces || []).join(', ')}
          </p>
          <div className="space-y-1.5 font-mono text-[11px] text-slate-700 break-all">
            <p>
              <span className="text-slate-500">App CDN (tag): </span>
              {typeof window !== 'undefined'
                ? `${window.location.origin}/cdn/${projectId}/${lastPublish.version}/en/${lastPublish.namespaces?.[0] || 'common'}`
                : `/cdn/${projectId}/${lastPublish.version}/…`}
            </p>
            <p>
              <span className="text-slate-500">Custom domain: </span>
              https://cdn.lexisync.app/{projectId}/{lastPublish.version}/en/
              {lastPublish.namespaces?.[0] || 'common'}.json
            </p>
            {lastPublish.sampleUrls?.[0]?.hash && (
              <p>
                <span className="text-slate-500">Immutable hash URL: </span>
                {lastPublish.sampleUrls[0].hash}
              </p>
            )}
          </div>
          <p className="text-[11px] text-emerald-900/70 mt-3">
            Verify: open the tag URL in a new tab — you should see JSON immediately after publish.
          </p>
        </div>
      )}

      <div className="flex gap-2 mb-6 border-b border-slate-200">
        {(
          [
            ['editor', 'Translations'],
            ['stats', 'CDN stats & audit'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
              tab === id
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {(msg || error) && (
        <p className={`mb-4 text-sm ${error ? 'text-red-600' : 'text-emerald-600'}`}>{error || msg}</p>
      )}

      {tab === 'stats' && (
        <div className="space-y-8">
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-semibold text-slate-900 mb-1">CDN downloads (last 30 days)</h2>
            <p className="text-sm text-slate-500 mb-4">
              Successful GETs on <code className="text-xs bg-slate-100 px-1 rounded">/api/cdn/…</code> per
              version.
            </p>
            {!insights ? (
              <p className="text-slate-400 text-sm">Loading…</p>
            ) : (
              <>
                <p className="text-3xl font-bold text-slate-900 mb-4">
                  {insights.cdn.totalHits.toLocaleString()}{' '}
                  <span className="text-base font-medium text-slate-500">hits</span>
                </p>
                {insights.cdn.versions.length === 0 ? (
                  <p className="text-sm text-slate-500">No CDN traffic recorded yet.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-left text-slate-500">
                      <tr>
                        <th className="pb-2 font-medium">Version</th>
                        <th className="pb-2 font-medium">Hits</th>
                        <th className="pb-2 font-medium">By day</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insights.cdn.versions.map((v) => (
                        <tr key={v.version} className="border-t border-slate-100">
                          <td className="py-2 font-mono text-xs">{v.version}</td>
                          <td className="py-2 font-semibold">{v.hits.toLocaleString()}</td>
                          <td className="py-2 text-xs text-slate-500">
                            {v.days
                              .slice(0, 7)
                              .map((d) => `${d.day}: ${d.hits}`)
                              .join(' · ')}
                            {v.days.length > 7 ? ' …' : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-semibold text-slate-900 mb-1">Publish audit log</h2>
            <p className="text-sm text-slate-500 mb-4">Who published which version, and when.</p>
            {!insights?.audit?.length ? (
              <p className="text-sm text-slate-500">No publishes recorded yet (new audit starts now).</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-slate-500">
                    <tr>
                      <th className="pb-2 font-medium">When</th>
                      <th className="pb-2 font-medium">Version</th>
                      <th className="pb-2 font-medium">Who</th>
                      <th className="pb-2 font-medium">Source</th>
                      <th className="pb-2 font-medium">Scope</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insights.audit.map((e) => (
                      <tr key={e.id} className="border-t border-slate-100 align-top">
                        <td className="py-2 text-xs text-slate-600 whitespace-nowrap">
                          {new Date(e.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 font-mono text-xs">{e.version}</td>
                        <td className="py-2">
                          <div className="font-medium">{e.userName || '—'}</div>
                          <div className="text-xs text-slate-500">{e.userEmail || e.userId || 'API key'}</div>
                        </td>
                        <td className="py-2 capitalize text-xs">{e.source}</td>
                        <td className="py-2 text-xs text-slate-600">
                          {e.languages?.join(', ')} · {e.namespaces?.join(', ')} · {e.slices} slices
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'editor' && (
        <>
          <div className="mb-6 grid lg:grid-cols-3 gap-4">
            <div className="p-4 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm font-medium text-slate-800 mb-2">Columns to show</p>
              <p className="text-xs text-slate-500 mb-3">
                Tip: enable <strong>nl</strong> next to <strong>{refLang}</strong> to edit Dutch while seeing
                English. Blur a cell to save.
              </p>
              <div className="flex flex-wrap gap-2">
                {catalog.languages.map((l) => {
                  const on = visibleLangs.includes(l.code);
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => toggleLangColumn(l.code)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                        on
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {l.code}
                      {l.isSource || l.code === refLang ? ' · source' : ''}
                      {l.name && l.name !== l.code ? ` (${l.name})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm font-medium text-slate-800 mb-2">Add language</p>
              <div className="flex flex-wrap gap-2 items-end">
                <label className="text-xs text-slate-500">
                  Code
                  <input
                    className="mt-1 block border border-slate-300 rounded-lg px-3 py-2 w-24 text-sm"
                    placeholder="de"
                    value={newLangCode}
                    onChange={(e) => setNewLangCode(e.target.value)}
                  />
                </label>
                <label className="text-xs text-slate-500">
                  Name (optional)
                  <input
                    className="mt-1 block border border-slate-300 rounded-lg px-3 py-2 w-40 text-sm"
                    placeholder="Deutsch"
                    value={newLangName}
                    onChange={(e) => setNewLangName(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !newLangCode.trim()}
                  onClick={() => void addLanguage()}
                  className="bg-slate-900 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-xl">
              <p className="text-sm font-medium text-slate-800 mb-1">AI translate</p>
              <p className="text-xs text-slate-500 mb-3">
                GPT-5 nano via Vercel AI Gateway. Only <strong>missing/empty</strong> target
                strings, or keys whose source changed after a previous AI run. Manual translations
                are left alone.
              </p>
              <div className="flex flex-wrap gap-2 items-end mb-3">
                <label className="text-xs text-slate-500">
                  Target language
                  <select
                    className="mt-1 block border border-slate-300 rounded-lg px-3 py-2 text-sm min-w-[8rem]"
                    value={aiTarget}
                    onChange={(e) => setAiTarget(e.target.value)}
                  >
                    {catalog.languages
                      .filter((l) => l.code !== refLang)
                      .map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.code}
                          {l.name && l.name !== l.code ? ` (${l.name})` : ''}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  disabled={!aiCanRun}
                  onClick={() => void runAiTranslate()}
                  className="bg-violet-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {aiBusy
                    ? 'Translating…'
                    : cooldownLeft > 0
                      ? `Regenerating… ${Math.ceil(cooldownLeft / 1000)}s`
                      : `Translate dirty → ${aiTarget || '…'}`}
                </button>
              </div>
              {cooldownLeft > 0 && (
                <div className="mb-2">
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-violet-500 transition-[width] duration-200"
                      style={{ width: `${cooldownPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Regeneration cooldown — button re-enables when the bar empties and source still has
                    dirty keys.
                  </p>
                </div>
              )}
              <p className="text-xs text-slate-600">
                {aiStatus == null
                  ? '…'
                  : !aiStatus.enabled
                    ? 'Pro feature — upgrade in Billing to unlock AI translate.'
                    : `${aiStatus.dirty} dirty key(s) for ${aiTarget}`}
              </p>
            </div>
          </div>

          <div className="mb-6 p-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-600">
            <p className="font-medium text-slate-800 mb-1">CDN (after publish)</p>
            <code className="break-all text-xs">
              {cdnBase}/api/cdn/{projectId}/{version || 'production'}/
              {sortedVisible[0] || refLang}/{catalog.namespaces[0]?.name || 'common'}
            </code>
          </div>

          {catalog.namespaces.length === 0 && (
            <p className="text-slate-500">No keys yet. Sync via CLI or enable saveMissing in your app.</p>
          )}

          {catalog.namespaces.map((ns) => (
            <section key={ns.name} className="mb-10">
              <h2 className="text-lg font-semibold text-slate-800 mb-3">
                Namespace <code className="text-sky-700">{ns.name}</code>
                <span className="text-slate-400 font-normal text-sm ml-2">{ns.keys.length} keys</span>
              </h2>
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                  <thead className="bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-medium sticky left-0 bg-slate-50 z-10">Key</th>
                      {sortedVisible.map((code) => (
                        <th key={code} className="px-4 py-3 font-medium">
                          <span className="font-mono">{code}</span>
                          {code === refLang ? (
                            <span className="ml-1 text-[10px] uppercase tracking-wide text-slate-400">
                              source
                            </span>
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ns.keys.map((k) => (
                      <tr key={k.id} className="border-t border-slate-100">
                        <td className="px-4 py-2 font-mono text-xs text-slate-600 align-top sticky left-0 bg-white z-10 w-48 max-w-[12rem] break-all">
                          {k.identifier}
                        </td>
                        {sortedVisible.map((code) => (
                          <td key={code} className="px-4 py-2 min-w-[14rem]">
                            <textarea
                              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm min-h-[2.5rem] resize-y"
                              defaultValue={k.translations[code] || ''}
                              key={`${k.id}-${code}-${k.translations[code] || ''}`}
                              disabled={busy}
                              rows={2}
                              placeholder={code === refLang ? '' : k.translations[refLang] || ''}
                              onBlur={(e) => {
                                const v = e.target.value;
                                if (v !== (k.translations[code] || '')) {
                                  void saveCell(ns.name, k.identifier, code, v);
                                }
                              }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
