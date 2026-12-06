'use client';

import { useTranslation } from 'react-i18next';
import { storageCopy } from '@/lib/editor-v2/storage-copy';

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
 * Shared by the v1 catalog editor and the Editor v2 project section routes
 * (Releases, CDN & audit): storage hint, last publish result, status line.
 */
export function PublishHint() {
  const { t, i18n } = useTranslation('dashboard');
  const storage = storageCopy(i18n?.language);
  return (
    <p className="text-xs text-slate-500 mb-4 max-w-3xl">
      {t('editor.publishHintStorage', { defaultValue: storage.publishHint })}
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
  const { t, i18n } = useTranslation('dashboard');
  const storage = storageCopy(i18n?.language);
  if (!lastPublish) return null;
  return (
    <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="font-semibold text-emerald-900">
          {t('editor.cdnLive', { defaultValue: '✓ CDN live — version' })}{' '}
          <code className="font-mono">{lastPublish.version}</code>
          {lastPublish.publishedAt ? (
            <span className="font-normal text-emerald-800/80 ml-2 text-xs">
              {new Date(lastPublish.publishedAt).toLocaleString()}
            </span>
          ) : null}
        </p>
        {lastPublish.blobOk === false && (
          <span className="text-xs font-medium text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
            {t('editor.storageWarning', { defaultValue: storage.storageWarning })}
          </span>
        )}
      </div>
      <p className="text-emerald-900/80 text-xs mb-3">
        {lastPublish.slices} slices · {(lastPublish.languages || []).join(', ')} · ns:{' '}
        {(lastPublish.namespaces || []).join(', ')}
      </p>
      <div className="space-y-1.5 font-mono text-[11px] text-slate-700 break-all">
        <p>
          <span className="text-slate-500">
            {t('editor.appCdn', { defaultValue: 'App CDN (tag):' })}{' '}
          </span>
          {typeof window !== 'undefined'
            ? `${window.location.origin}/cdn/${projectId}/${lastPublish.version}/en/${lastPublish.namespaces?.[0] || 'common'}`
            : `/cdn/${projectId}/${lastPublish.version}/…`}
        </p>
        {process.env.NEXT_PUBLIC_CDN_URL && (
          <p>
            <span className="text-slate-500">
              {t('editor.customDomain', { defaultValue: 'Custom domain:' })}{' '}
            </span>
            {process.env.NEXT_PUBLIC_CDN_URL.replace(/\/$/, '')}/{projectId}/{lastPublish.version}
            /en/
            {lastPublish.namespaces?.[0] || 'common'}.json
          </p>
        )}
        {lastPublish.sampleUrls?.[0]?.hash && (
          <p>
            <span className="text-slate-500">
              {t('editor.immutableUrl', { defaultValue: 'Immutable hash URL:' })}{' '}
            </span>
            {lastPublish.sampleUrls[0].hash}
          </p>
        )}
      </div>
      <p className="text-[11px] text-emerald-900/70 mt-3">
        {t('editor.verifyCdn', {
          defaultValue:
            'Verify: open the tag URL in a new tab — you should see JSON immediately after publish.',
        })}
      </p>
    </div>
  );
}

export function StatusMessage({ msg, error }: { msg: string; error: string }) {
  if (!msg && !error) return null;
  return (
    <p className={`mb-4 text-sm ${error ? 'text-red-600' : 'text-emerald-600'}`}>{error || msg}</p>
  );
}
