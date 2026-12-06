'use client';

import type { DiffSegment } from '@/lib/editor-v2/diff';
import type { TimelineEntry } from '@/lib/editor-v2/history';
import { useEditorLocale, useEditorT } from './use-editor-t';
import { originLabel } from '@/lib/editor-v2/i18n/format';

/** Inline word diff: removed words struck through, added words highlighted. */
export function DiffText({ diff }: { diff: DiffSegment[] }) {
  return (
    <span className="whitespace-pre-wrap break-words">
      {diff.map((d, i) =>
        d.op === 'eq' ? (
          <span key={i}>{d.text}</span>
        ) : d.op === 'del' ? (
          <del key={i} data-testid="diff-del" className="bg-rose-50 text-rose-700">
            {d.text}
          </del>
        ) : (
          <ins
            key={i}
            data-testid="diff-add"
            className="bg-emerald-50 text-emerald-800 no-underline"
          >
            {d.text}
          </ins>
        ),
      )}
    </span>
  );
}

/**
 * History tab of the right panel (ED-16): the revision timeline of the
 * focused language row with author, origin, time and an inline diff against
 * the previous revision. Restore asks first and creates a new revision.
 */
export function KeyHistoryPanel({
  lang,
  entries,
  loading,
  error,
  onRestore,
}: {
  lang: string | null;
  entries: TimelineEntry[] | null;
  loading: boolean;
  error: boolean;
  onRestore: (entry: TimelineEntry) => void;
}) {
  const t = useEditorT();
  const locale = useEditorLocale();
  if (!lang) return <p className="text-slate-500">{t('historyPickRow')}</p>;
  if (error) return <p className="text-rose-700">{t('historyError')}</p>;
  if (!entries) return <p className="text-slate-500">{loading ? t('historyLoading') : ''}</p>;
  if (!entries.length) return <p className="text-slate-500">{t('historyEmpty', { lang })}</p>;
  return (
    <ol data-testid="key-history" aria-label={t('historyLabel', { lang })} className="space-y-3">
      {entries.map((e) => (
        <li key={e.id} data-testid="history-entry" data-revision={e.revision} className="text-sm">
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <span className="font-mono">#{e.revision}</span>
            <span>{e.actorEmail ?? t('historyNoAuthor')}</span>
            <span className="rounded bg-slate-100 px-1">{originLabel(t, e.origin)}</span>
            <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString(locale)}</time>
          </div>
          <div className="mt-0.5 rounded bg-slate-50 p-1.5">
            <DiffText diff={e.diff} />
          </div>
          {e.current ? (
            <span className="text-[11px] text-slate-500">{t('historyCurrent')}</span>
          ) : (
            <button
              type="button"
              data-testid="history-restore"
              onClick={() => onRestore(e)}
              className="text-[11px] text-lx-accent hover:underline"
            >
              {t('historyRestore')}
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}
