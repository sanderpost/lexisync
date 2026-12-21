'use client';

import { useEditorT } from '@/components/editor/use-editor-t';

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
  const customBase = (process.env.NEXT_PUBLIC_CDN_URL || '').replace(/\/$/, '');
  const customUrl = `${customBase}/${projectId}/${lastPublish.version}/en/${lastPublish.namespaces?.[0] || 'common'}.json`;
  return (
    <div className="mb-6 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="font-semibold text-emerald-900 dark:text-emerald-200">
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
