'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, X } from 'lucide-react';
import { buildCdnSliceTemplate, buildSdkSnippet } from '@/lib/project-overview-format';
import { useEditorT } from './use-editor-t';

export type PublishDialogCounts = {
  publishableAll: number;
  publishableApproved: number;
  draft: number;
  unreviewed: number;
};

export type PublishSuccessResult = {
  version: string;
  revisionLabel: string;
  entryCount: number;
  cdnUrl: string;
  sdkSnippet: string;
  onlyApproved: boolean;
  /** BUG-06: nothing changed since the last publication on this version. */
  unchanged?: boolean;
};

/**
 * UX-01: shared Publish dialog for both Project Overview and Translations editor.
 * Holds the "Approved only" toggle, shows publish/excluded counts, and displays
 * post-publish confirmation with revision label and copyable CDN URL / SDK snippet.
 */
export function PublishDialog({
  open,
  projectId,
  version = 'production',
  referenceLng = 'en',
  firstNamespace = 'common',
  cdnBase,
  nextRevisionNumber,
  counts,
  onClose,
  onPublished,
}: {
  open: boolean;
  projectId: string;
  version?: string;
  referenceLng?: string;
  firstNamespace?: string;
  cdnBase?: string;
  /** Next revision number (e.g. publicationCount + 1) when known. */
  nextRevisionNumber?: number;
  counts?: PublishDialogCounts | null;
  onClose: () => void;
  onPublished?: (result: PublishSuccessResult) => void;
}) {
  const t = useEditorT();
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PublishSuccessResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<'cdn' | 'sdk' | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setResult(null);
    setCopiedKey(null);
    setOnlyApproved(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !publishing) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, publishing, onClose]);

  if (!open) return null;

  const willPublishCount = counts
    ? onlyApproved
      ? counts.publishableApproved
      : counts.publishableAll
    : null;
  const excludedUnreviewed = counts && onlyApproved ? counts.unreviewed : 0;
  const draftCount = counts?.draft ?? 0;

  async function copyText(key: 'cdn' | 'sdk', text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      // Ignore clipboard permission failures in headless/restricted environments.
    }
  }

  async function handlePublish() {
    setPublishing(true);
    setError('');
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version, onlyApproved }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        version?: string;
        entryCount?: number;
        cdnBase?: string;
        cdnTagUrl?: string;
        error?: string;
        unchanged?: boolean;
      };
      if (!res.ok) throw new Error(body.error || t('publishFailed'));

      const effectiveVersion = body.version || version;
      const effectiveCdnBase =
        body.cdnBase ||
        cdnBase ||
        (typeof window !== 'undefined' ? `${window.location.origin}/cdn` : '/cdn');
      const cdnUrl =
        body.cdnTagUrl ||
        buildCdnSliceTemplate(
          effectiveCdnBase,
          projectId,
          effectiveVersion,
          referenceLng,
          firstNamespace,
        );
      const sdkSnippet = buildSdkSnippet({
        projectId,
        cdnBase: effectiveCdnBase,
        version: effectiveVersion,
        referenceLng,
        firstNamespace,
      });
      const revisionLabel = nextRevisionNumber ? `v${nextRevisionNumber}` : effectiveVersion;
      const success: PublishSuccessResult = {
        version: effectiveVersion,
        revisionLabel,
        entryCount: body.entryCount ?? willPublishCount ?? 0,
        cdnUrl,
        sdkSnippet,
        onlyApproved,
        unchanged: body.unchanged === true,
      };
      setResult(success);
      onPublished?.(success);
      window.setTimeout(() => closeRef.current?.focus(), 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('publishFailed'));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !publishing) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lx-publish-dialog-title"
        data-testid="publish-dialog"
        className="w-full max-w-lg rounded-xl border border-lx-line bg-white p-5 text-lx-ink shadow-xl dark:bg-lx-surface"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="lx-publish-dialog-title" className="text-base font-semibold text-lx-ink">
              {result ? t('publishDialog.successTitle') : t('publishDialog.title')}
            </h2>
            <p className="mt-0.5 text-xs text-lx-ink-muted">
              {result
                ? t('publishDialog.successSubtitle', {
                    revision: result.revisionLabel,
                    version: result.version,
                  })
                : t(onlyApproved ? 'publishApprovedConfirm' : 'publishConfirm')}
            </p>
          </div>
          <button
            type="button"
            ref={closeRef}
            onClick={onClose}
            disabled={publishing}
            aria-label={t('publishDialog.done')}
            className="rounded-md p-1 text-lx-ink-muted hover:bg-slate-100 hover:text-lx-ink dark:hover:bg-lx-surface-hover disabled:opacity-50"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {result ? (
          <div data-testid="publish-dialog-success" className="mt-4 space-y-4">
            {result.unchanged ? (
              <p
                role="status"
                data-testid="publish-dialog-unchanged"
                className="rounded-lg border border-lx-line bg-slate-50 px-3 py-2.5 text-xs text-lx-ink dark:bg-lx-surface-subtle"
              >
                {t('publishUnchanged', { version: result.version })}
              </p>
            ) : null}
            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span data-testid="publish-dialog-revision">
                {t('publishDialog.publishedRevision', {
                  revision: result.revisionLabel,
                  count: result.entryCount,
                })}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-lx-ink">
                  {t('publishDialog.cdnUrlLabel')}
                </span>
                <button
                  type="button"
                  data-testid="publish-copy-cdn"
                  onClick={() => void copyText('cdn', result.cdnUrl)}
                  className="inline-flex items-center gap-1 rounded border border-lx-line px-2 py-0.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                >
                  {copiedKey === 'cdn' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKey === 'cdn' ? t('publishDialog.copied') : t('publishDialog.copyUrl')}
                </button>
              </div>
              <code className="block overflow-x-auto rounded-md border border-lx-line bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-lx-ink dark:bg-lx-canvas">
                {result.cdnUrl}
              </code>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-lx-ink">
                  {t('publishDialog.sdkSnippetLabel')}
                </span>
                <button
                  type="button"
                  data-testid="publish-copy-sdk"
                  onClick={() => void copyText('sdk', result.sdkSnippet)}
                  className="inline-flex items-center gap-1 rounded border border-lx-line px-2 py-0.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
                >
                  {copiedKey === 'sdk' ? <Check size={12} /> : <Copy size={12} />}
                  {copiedKey === 'sdk' ? t('publishDialog.copied') : t('publishDialog.copySnippet')}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-md border border-lx-line bg-slate-50 p-2.5 font-mono text-[11px] leading-relaxed text-lx-ink dark:bg-lx-canvas">
                {result.sdkSnippet}
              </pre>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                data-testid="publish-dialog-done"
                onClick={onClose}
                className="rounded-md bg-lx-accent px-3.5 py-1.5 text-xs font-medium text-lx-accent-ink hover:opacity-95"
              >
                {t('publishDialog.done')}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <label
              htmlFor="lx-publish-only-approved"
              className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-lx-line bg-slate-50 p-3 dark:bg-lx-canvas"
            >
              <input
                id="lx-publish-only-approved"
                type="checkbox"
                data-testid="publish-only-approved-toggle"
                checked={onlyApproved}
                onChange={(e) => setOnlyApproved(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-lx-line text-lx-accent focus:ring-lx-accent"
              />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-lx-ink">
                  {t('publishOnlyApproved')}
                </span>
                <span className="mt-0.5 block text-[11px] text-lx-ink-muted">
                  {t('publishOnlyApprovedHint')}
                </span>
              </div>
            </label>

            {counts && willPublishCount !== null && (
              <div
                data-testid="publish-dialog-summary"
                className="space-y-1.5 rounded-lg border border-lx-line bg-white p-3 text-xs dark:bg-lx-surface-subtle"
              >
                <div className="flex items-center justify-between">
                  <span className="text-lx-ink-muted">{t('publishDialog.willPublishLabel')}</span>
                  <span className="font-semibold tabular-nums text-lx-ink">{willPublishCount}</span>
                </div>
                {draftCount > 0 && (
                  <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
                    <span>{t('publishDraftsNote', { count: draftCount })}</span>
                    <span className="font-semibold tabular-nums">{draftCount}</span>
                  </div>
                )}
                {excludedUnreviewed > 0 && (
                  <div className="flex items-center justify-between text-lx-ink-muted">
                    <span>{t('publishDialog.excludedUnreviewedLabel')}</span>
                    <span className="font-semibold tabular-nums">{excludedUnreviewed}</span>
                  </div>
                )}
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={publishing}
                className="rounded-md border border-lx-line px-3 py-1.5 text-xs font-medium text-lx-ink hover:bg-slate-50 dark:hover:bg-lx-surface-hover disabled:opacity-50"
              >
                {t('publishDialog.cancel')}
              </button>
              <button
                type="button"
                data-testid="publish-dialog-submit"
                onClick={() => void handlePublish()}
                disabled={publishing}
                aria-busy={publishing}
                className="rounded-md bg-lx-accent px-3.5 py-1.5 text-xs font-medium text-lx-accent-ink hover:opacity-95 disabled:opacity-50"
              >
                {publishing ? t('publishing') : t('publish')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
