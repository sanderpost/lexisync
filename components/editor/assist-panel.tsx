'use client';

import type { Suggestion } from '@/lib/editor-v2/assist';
import { useEditorT } from './use-editor-t';
import { findingMessage, suggestionLabel } from '@/lib/editor-v2/i18n/format';
import type { AiError, AssistData } from './use-assist';

/** Assist tab (ED-9): numbered suggestions; Alt+n or a click takes one over. */
export function AssistPanel({
  data,
  loading,
  error,
  isSource,
  onAccept,
  ai,
}: {
  data: AssistData | null;
  loading: boolean;
  error: boolean;
  isSource: boolean;
  onAccept: (s: Suggestion) => void;
  /** ED-10: AI action; hidden when the platform toggle is off. */
  ai?: { loading: boolean; error: AiError | null; onRequest: () => void };
}) {
  const t = useEditorT();
  if (isSource) return <p className="text-slate-500 dark:text-slate-400">{t('assistSource')}</p>;
  if (error) return <p className="text-rose-600 dark:text-rose-400">{t('assistFailed')}</p>;
  if (!data)
    return (
      <p className="text-slate-500 dark:text-slate-400">
        {loading ? t('assistLoading') : t('assistPick')}
      </p>
    );
  const { suggestions, glossary } = data;
  return (
    <div data-testid="assist-panel" className="space-y-3">
      {data.aiEnabled && ai && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="assist-ai"
            disabled={ai.loading}
            onClick={ai.onRequest}
            className="rounded border border-lx-line px-2 py-1 text-[12px] hover:border-lx-accent disabled:opacity-60"
          >
            {ai.loading ? t('aiLoading') : t('aiRequest')}
          </button>
          {ai.error && (
            <span
              data-testid="assist-ai-error"
              className="text-[11px] text-rose-700 dark:text-rose-300"
            >
              {t(`aiError.${ai.error}`)}
            </span>
          )}
        </div>
      )}
      {suggestions.length === 0 ? (
        <p className="text-slate-500 dark:text-slate-400">{t('assistNone')}</p>
      ) : (
        <ol className="space-y-1.5">
          {suggestions.map((s, i) => (
            <li key={i}>
              <button
                type="button"
                data-testid="assist-suggestion"
                data-kind={s.kind}
                onClick={() => onAccept(s)}
                className="w-full rounded border border-lx-line px-2 py-1.5 text-left hover:border-lx-accent hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
              >
                <span className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {s.n !== null && (
                    <kbd className="rounded border border-slate-300 dark:border-lx-line-strong px-1 font-mono">
                      {s.n}
                    </kbd>
                  )}
                  <span>{suggestionLabel(t, s)}</span>
                </span>
                <span className="mt-0.5 block whitespace-pre-wrap break-words text-slate-900 dark:text-lx-ink">
                  {s.text}
                </span>
                {s.diff && (
                  <span
                    data-testid="assist-diff"
                    className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400"
                    title={t('assistDiff')}
                  >
                    {s.diff.map((d, j) =>
                      d.op === 'eq' ? (
                        <span key={j}>{d.text}</span>
                      ) : d.op === 'del' ? (
                        <del
                          key={j}
                          className="bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"
                        >
                          {d.text}
                        </del>
                      ) : (
                        <ins
                          key={j}
                          className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 no-underline"
                        >
                          {d.text}
                        </ins>
                      ),
                    )}
                  </span>
                )}
                {s.findings?.map((f, j) => (
                  <span
                    key={j}
                    data-severity={f.severity}
                    className={`mt-1 block text-[11px] ${f.severity === 'error' ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}`}
                  >
                    {f.severity === 'error' ? '✗ ' : '! '}
                    {findingMessage(t, f)}
                  </span>
                ))}
              </button>
            </li>
          ))}
        </ol>
      )}
      {!data.fuzzyAvailable && (
        <p data-testid="assist-no-fuzzy" className="text-[11px] text-slate-500 dark:text-slate-400">
          {t('assistNoFuzzy')}
        </p>
      )}
      {(data.duplicates?.length ?? 0) > 0 && (
        <section aria-label={t('assistDuplicates')}>
          <h3 className="pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {t('assistDuplicates')}
          </h3>
          <ul className="space-y-0.5 text-[12px]" data-testid="assist-duplicates">
            {data.duplicates!.map((d) => (
              <li key={d.keyId}>
                <span className="font-mono">
                  {d.namespace}:{d.identifier}
                </span>{' '}
                <span
                  className={
                    d.value
                      ? 'text-slate-800 dark:text-slate-200'
                      : 'text-slate-600 dark:text-slate-400'
                  }
                >
                  {d.value || t('assistDupEmpty')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {glossary.length > 0 && (
        <section aria-label={t('assistGlossary')}>
          <h3 className="pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {t('assistGlossary')}
          </h3>
          <ul className="space-y-0.5 text-[12px]" data-testid="assist-glossary">
            {glossary.map((g) => (
              <li key={g.id}>
                <span className="font-medium">{g.sourceTerm}</span>{' '}
                {g.kind === 'forbidden' ? (
                  <span className="text-rose-700 dark:text-rose-300">{t('glossaryForbidden')}</span>
                ) : (
                  <>
                    → <span>{g.targetTerm}</span>{' '}
                    <span className="text-slate-500 dark:text-slate-400">
                      ({g.kind === 'required' ? t('glossaryRequired') : t('glossaryPreferred')})
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
