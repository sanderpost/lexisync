'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useEditorT } from '@/components/editor/use-editor-t';
import type { ManifestRow } from './project-releases-panel';

/** Result of POST /api/publish (publish or rollback), shown as the CDN banner. */
export type LastPublish = {
  version?: string;
  slices?: number;
  blobOk?: boolean;
  languages?: string[];
  namespaces?: string[];
  sampleUrls?: { tag: string; hash: string; language: string; namespace: string }[];
  languagesUrl?: string;
  publishedAt?: string;
  error?: string;
  manifestId?: string;
  /** BUG-06: publish skipped because nothing changed since the last publication. */
  unchanged?: boolean;
};

/**
 * Shared by the Editor v2 project section routes (Releases, CDN & audit):
 * storage hint, last publish result, status line.
 */
export function PublishHint() {
  const t = useEditorT();
  return (
    <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 max-w-3xl">
      {t('storage.publishHint')}
    </p>
  );
}

export function PublishResultBanner({
  projectId,
  lastPublish,
}: {
  projectId: string;
  lastPublish: LastPublish | null;
}) {
  const et = useEditorT();
  if (!lastPublish) return null;
  const unchanged = lastPublish.unchanged === true && !lastPublish.error;
  const customBase = (process.env.NEXT_PUBLIC_CDN_URL || '').replace(/\/$/, '');
  const customUrl = `${customBase}/${projectId}/${lastPublish.version}/en/${lastPublish.namespaces?.[0] || 'common'}.json`;
  return (
    <div
      data-testid={unchanged ? 'publish-unchanged-notice' : 'publish-result-banner'}
      className={
        unchanged
          ? 'mb-6 rounded-xl border border-lx-line bg-slate-50 dark:bg-lx-surface-subtle p-4 text-sm'
          : 'mb-6 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-sm'
      }
    >
      {unchanged ? (
        <p role="status" className="mb-2 font-medium text-lx-ink">
          {et('publishUnchanged', { version: lastPublish.version || '' })}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p
          className={
            unchanged
              ? 'font-semibold text-lx-ink'
              : 'font-semibold text-emerald-900 dark:text-emerald-200'
          }
        >
          {et('storage.cdnLive')} <code className="font-mono">{lastPublish.version}</code>
          {lastPublish.publishedAt ? (
            <span className="font-normal text-emerald-800/80 ml-2 text-xs">
              {new Date(lastPublish.publishedAt).toLocaleString()}
            </span>
          ) : null}
        </p>
        {lastPublish.blobOk === false && (
          <span className="text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/40 px-2 py-0.5 rounded">
            {et('storage.storageWarning')}
          </span>
        )}
      </div>
      <p className="text-emerald-900/80 text-xs mb-3">
        {et('storage.slicesLine', {
          slices: lastPublish.slices ?? 0,
          languages: (lastPublish.languages || []).join(', '),
          namespaces: (lastPublish.namespaces || []).join(', '),
        })}
      </p>
      <div className="space-y-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-200 break-all">
        <p>
          <span className="text-slate-500 dark:text-slate-400">{et('storage.appCdn')} </span>
          {typeof window !== 'undefined'
            ? `${window.location.origin}/cdn/${projectId}/${lastPublish.version}/en/${lastPublish.namespaces?.[0] || 'common'}`
            : `/cdn/${projectId}/${lastPublish.version}/…`}
        </p>
        {process.env.NEXT_PUBLIC_CDN_URL && (
          <p>
            <span className="text-slate-500 dark:text-slate-400">
              {et('storage.customDomain')}{' '}
            </span>
            {customUrl}
          </p>
        )}
        {lastPublish.sampleUrls?.[0]?.hash && (
          <p>
            <span className="text-slate-500 dark:text-slate-400">
              {et('storage.immutableUrl')}{' '}
            </span>
            {lastPublish.sampleUrls[0].hash}
          </p>
        )}
      </div>
      <p className="text-[11px] text-emerald-900/70 mt-3">{et('storage.verifyCdn')}</p>
    </div>
  );
}

export function StatusMessage({ msg, error }: { msg: string; error: string }) {
  if (!msg && !error) return null;
  return (
    <p
      className={`mb-4 text-sm ${error ? 'text-red-600 dark:text-red-300' : 'text-emerald-600 dark:text-emerald-300'}`}
    >
      {error || msg}
    </p>
  );
}

/** BUG-06: expandable per-manifest list of public tag + immutable CDN URLs with copy buttons. */
export function ManifestUrls({
  manifest,
  open,
  onToggle,
}: {
  manifest: ManifestRow;
  open: boolean;
  onToggle: () => void;
}) {
  const et = useEditorT();
  const [copied, setCopied] = useState<string | null>(null);
  const urls = manifest.cdnUrls || [];
  if (manifest.status !== 'published' || urls.length === 0) return null;
  const panelId = `manifest-urls-${manifest.id}`;

  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      // Clipboard unavailable (permissions / insecure context): leave the URL selectable.
    }
  }

  function copyButton(key: string, text: string, label: string) {
    const done = copied === key;
    return (
      <button
        type="button"
        onClick={() => void copy(key, text)}
        aria-label={`${done ? et('manifestUrls.copied') : et('manifestUrls.copy')} ${label}`}
        data-testid={`manifest-copy-${key}`}
        className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded border border-lx-line px-2 py-0.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
      >
        {done ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
        {done ? et('manifestUrls.copied') : et('manifestUrls.copy')}
      </button>
    );
  }

  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        data-testid={`manifest-urls-toggle-${manifest.id}`}
        className="rounded border border-lx-line px-2 py-1 text-xs text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
      >
        {open ? et('manifestUrls.hide') : et('manifestUrls.show')}
      </button>
      {open ? (
        <div
          id={panelId}
          data-testid={panelId}
          className="mt-2 space-y-2 rounded-lg border border-lx-line bg-slate-50 p-2 dark:bg-lx-canvas"
        >
          <p className="sr-only" aria-live="polite">
            {copied ? et('manifestUrls.copied') : ''}
          </p>
          {urls.map((u) => {
            const slice = `${u.language}/${u.namespace}`;
            const tagKey = `${manifest.id}-tag-${slice}`;
            const hashKey = `${manifest.id}-immutable-${slice}`;
            return (
              <div key={slice} className="space-y-1">
                <p className="text-[11px] font-medium text-lx-ink-muted">{slice}</p>
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-[11px] text-lx-ink-muted">
                    {et('manifestUrls.tag')}
                  </span>
                  <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-lx-ink">
                    {u.tag}
                  </code>
                  {copyButton(tagKey, u.tag, `${et('manifestUrls.tag')} ${slice}`)}
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-[11px] text-lx-ink-muted">
                    {et('manifestUrls.immutable')}
                  </span>
                  <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-lx-ink">
                    {u.immutable}
                  </code>
                  {copyButton(hashKey, u.immutable, `${et('manifestUrls.immutable')} ${slice}`)}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
