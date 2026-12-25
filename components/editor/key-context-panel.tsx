'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DiffSegment } from '@/lib/editor-v2/diff';
import type { OtherLanguage } from '@/lib/editor-v2/history';
import { useEditorT } from './use-editor-t';
import { DiffText } from './key-history-panel';
import type { CatalogKey, KeyMetaPatch } from './use-catalog';

/**
 * Context tab of the right panel (ED-2 / ED-7): the focused key, its source
 * text and editable metadata (description, max length, tags), saved through
 * PATCH /api/catalog/key. ED-16: the key in the other languages (hidden
 * ones too: copy into the editor, or reveal the row for this key) and, for a
 * stale row, the source diff since the revision it was based on. ED-18:
 * the key's screenshots below the other languages.
 */
export function KeyContextPanel({
  projectId,
  keyData,
  source,
  lang,
  onSaved,
  focusDescription = 0,
  others,
  onCopy,
  onReveal,
  stale,
  screenshots,
}: {
  projectId: string;
  keyData: CatalogKey;
  source: string;
  lang: string | null;
  onSaved: (keyId: string, patch: KeyMetaPatch) => void;
  /** Bumped by the E shortcut: focus the description field. */
  focusDescription?: number;
  others?: OtherLanguage[];
  onCopy?: (o: OtherLanguage) => void;
  onReveal?: (code: string) => void;
  /** Set for a stale target row; diff null = base revision unknown (or loading). */
  stale?: { loading: boolean; diff: { revision: number; diff: DiffSegment[] } | null };
  /** ED-18: the key's screenshots section (rendered by the shell). */
  screenshots?: ReactNode;
}) {
  const t = useEditorT();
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
        <dt className="text-xs text-slate-500 dark:text-slate-400">{t('ctxKey')}</dt>
        <dd className="break-all font-mono text-xs">{keyData.identifier}</dd>
        <dt className="text-xs text-slate-500 dark:text-slate-400">{t('ctxNamespace')}</dt>
        <dd className="font-mono text-xs">{keyData.namespace}</dd>
        <dt className="text-xs text-slate-500 dark:text-slate-400">
          {t('ctxSource')} ({source}){lang && lang !== source ? ` → ${lang}` : ''}
        </dt>
        <dd className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-slate-700 dark:bg-lx-surface-subtle dark:text-slate-200">
          {sourceText || (
            <span className="italic text-slate-600 dark:text-slate-300">{t('emptySource')}</span>
          )}
        </dd>
      </dl>
      {stale && (
        <section
          data-testid="ctx-stale"
          className="rounded border border-amber-200 bg-amber-50 p-2 dark:border-amber-800/60 dark:bg-amber-950/50"
        >
          <h3 className="text-xs font-medium text-amber-900 dark:text-amber-200">
            {t('ctxStale')}
          </h3>
          {stale.diff ? (
            <p className="mt-1 text-sm">
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                {t('ctxStaleFrom', { rev: stale.diff.revision })}
              </span>
              <DiffText diff={stale.diff.diff} />
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {stale.loading ? '…' : t('ctxStaleUnknown')}
            </p>
          )}
        </section>
      )}
      {others && others.length > 0 && (
        <section data-testid="ctx-others">
          <h3 className="text-xs text-slate-500 dark:text-slate-400" title={t('ctxOthersHint')}>
            {t('ctxOthers')}
          </h3>
          <ul className="mt-1 space-y-1">
            {others.map((o) => (
              <li key={o.code} data-testid="ctx-other" data-lang={o.code} className="flex gap-2">
                <span className="w-10 shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {o.n !== null ? `${o.n} ` : ''}
                  {o.code}
                </span>
                {o.value ? (
                  <button
                    type="button"
                    data-testid="ctx-copy"
                    title={t('ctxCopy', { code: o.code })}
                    onClick={() => onCopy?.(o)}
                    className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded px-1 text-left hover:bg-slate-100 dark:hover:bg-lx-surface-hover"
                  >
                    {o.value}
                  </button>
                ) : (
                  <span className="flex-1 italic text-slate-600 dark:text-slate-300">
                    {t('ctxEmpty')}
                  </span>
                )}
                {o.hidden && (
                  <span className="shrink-0 text-[11px]">
                    <span className="mr-1 text-slate-600 dark:text-slate-300">
                      {t('ctxHiddenLang')}
                    </span>
                    <button
                      type="button"
                      data-testid="ctx-reveal"
                      title={t('ctxRevealHint')}
                      onClick={() => onReveal?.(o.code)}
                      className="text-lx-accent-text hover:underline"
                    >
                      {t('ctxReveal')}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {screenshots}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="block text-xs text-slate-600 dark:text-slate-300">
          {t('ctxDescription')}
          <textarea
            ref={descRef}
            data-testid="ctx-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="mt-0.5 w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
          />
        </label>
        <label className="block text-xs text-slate-600 dark:text-slate-300">
          {t('ctxMaxLength')}
          <input
            data-testid="ctx-maxLength"
            type="number"
            min={1}
            value={maxLength}
            onChange={(e) => setMaxLength(e.target.value)}
            className="mt-0.5 w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
          />
        </label>
        <label className="block text-xs text-slate-600 dark:text-slate-300">
          {t('ctxTags')}
          <input
            data-testid="ctx-tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            className="mt-0.5 w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
          />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            data-testid="ctx-save"
            disabled={state === 'saving'}
            className="rounded bg-lx-accent px-2 py-1 text-xs text-lx-accent-ink disabled:opacity-50"
          >
            {t('ctxSave')}
          </button>
          <span role="status" className="text-xs text-slate-500 dark:text-slate-400">
            {state === 'saved'
              ? t('ctxSaved')
              : state === 'failed'
                ? `${t('ctxSaveFailed')}${error ? `: ${error}` : ''}`
                : ''}
          </span>
        </div>
      </form>
    </div>
  );
}
