'use client';

import { useEffect, useRef, useState } from 'react';
import { NL } from './copy-nl';
import type { CatalogKey, KeyMetaPatch } from './use-catalog';

/**
 * Context tab of the right panel (ED-2 / ED-7): the focused key, its source
 * text and editable metadata (description, max length, tags), saved through
 * PATCH /api/catalog/key.
 */
export function KeyContextPanel({
  projectId,
  keyData,
  source,
  lang,
  onSaved,
  focusDescription = 0,
}: {
  projectId: string;
  keyData: CatalogKey;
  source: string;
  lang: string | null;
  onSaved: (keyId: string, patch: KeyMetaPatch) => void;
  /** Bumped by the E shortcut: focus the description field. */
  focusDescription?: number;
}) {
  const descRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusDescription) descRef.current?.focus();
  }, [focusDescription]);
  const [description, setDescription] = useState(keyData.description ?? '');
  const [maxLength, setMaxLength] = useState(keyData.maxLength ? String(keyData.maxLength) : '');
  const [tags, setTags] = useState((keyData.tags || []).join(', '));
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    setDescription(keyData.description ?? '');
    setMaxLength(keyData.maxLength ? String(keyData.maxLength) : '');
    setTags((keyData.tags || []).join(', '));
    setState('idle');
    setError('');
  }, [keyData.id, keyData.description, keyData.maxLength, keyData.tags]);

  async function save() {
    setState('saving');
    setError('');
    const n = maxLength.trim() ? Number(maxLength) : null;
    const body = {
      projectId,
      keyId: keyData.id,
      description: description.trim() ? description.trim() : null,
      maxLength: n,
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };
    try {
      const res = await fetch('/api/catalog/key', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as KeyMetaPatch & { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      onSaved(keyData.id, {
        description: data.description ?? null,
        maxLength: data.maxLength ?? null,
        tags: data.tags || [],
      });
      setState('saved');
    } catch (e) {
      setState('failed');
      setError(e instanceof Error ? e.message : '');
    }
  }

  const sourceText = keyData.translations[source] ?? '';
  return (
    <div data-testid="key-context" className="space-y-3 text-sm">
      <dl className="space-y-1">
        <dt className="text-xs text-slate-500">{NL.ctxKey}</dt>
        <dd className="break-all font-mono text-xs">{keyData.identifier}</dd>
        <dt className="text-xs text-slate-500">{NL.ctxNamespace}</dt>
        <dd className="font-mono text-xs">{keyData.namespace}</dd>
        <dt className="text-xs text-slate-500">
          {NL.ctxSource} ({source}){lang && lang !== source ? ` → ${lang}` : ''}
        </dt>
        <dd className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-slate-700">
          {sourceText || <span className="italic text-slate-400">{NL.emptySource}</span>}
        </dd>
      </dl>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="block text-xs text-slate-600">
          {NL.ctxDescription}
          <textarea
            ref={descRef}
            data-testid="ctx-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="mt-0.5 w-full rounded border border-lx-line px-2 py-1 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-600">
          {NL.ctxMaxLength}
          <input
            data-testid="ctx-maxLength"
            type="number"
            min={1}
            value={maxLength}
            onChange={(e) => setMaxLength(e.target.value)}
            className="mt-0.5 w-full rounded border border-lx-line px-2 py-1 text-sm"
          />
        </label>
        <label className="block text-xs text-slate-600">
          {NL.ctxTags}
          <input
            data-testid="ctx-tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            className="mt-0.5 w-full rounded border border-lx-line px-2 py-1 text-sm"
          />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            data-testid="ctx-save"
            disabled={state === 'saving'}
            className="rounded bg-lx-accent px-2 py-1 text-xs text-white disabled:opacity-50"
          >
            {NL.ctxSave}
          </button>
          <span role="status" className="text-xs text-slate-500">
            {state === 'saved'
              ? NL.ctxSaved
              : state === 'failed'
                ? `${NL.ctxSaveFailed}${error ? `: ${error}` : ''}`
                : ''}
          </span>
        </div>
      </form>
    </div>
  );
}
