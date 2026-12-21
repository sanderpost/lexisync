'use client';

import { useState, type FormEvent } from 'react';
import type { EditorGlossaryTerm } from '@/lib/editor-v2/glossary';
import { termHint } from '@/lib/editor-v2/glossary';
import { useEditorT } from './use-editor-t';

/** The entry an upsert would overwrite: same source term (exact) and language. */
export function existingEntry(
  terms: EditorGlossaryTerm[],
  sourceTerm: string,
  languageCode: string | null,
): EditorGlossaryTerm | undefined {
  return terms.find(
    (t) => t.sourceTerm === sourceTerm && (t.languageCode ?? null) === languageCode,
  );
}

export type QuickAddState = { sourceTerm: string; lang: string | null };
export type QuickAddValue = {
  sourceTerm: string;
  targetTerm: string | null;
  kind: 'required' | 'preferred' | 'forbidden';
  languageCode: string | null;
  caseSensitive: boolean;
};

/** ED-13 quick add (Cmd/Ctrl+Shift+G on selected source text). Enter adds, Esc cancels. */
export function GlossaryQuickAdd({
  state,
  languages,
  busy,
  terms = [],
  onSubmit,
  onCancel,
}: {
  state: QuickAddState;
  languages: string[];
  busy: boolean;
  /** Existing glossary (all entries): overwriting one needs a confirmation. */
  terms?: EditorGlossaryTerm[];
  onSubmit: (v: QuickAddValue) => void;
  onCancel: () => void;
}) {
  const t = useEditorT();
  const [targetTerm, setTargetTerm] = useState('');
  const [kind, setKind] = useState<QuickAddValue['kind']>('required');
  const [lang, setLang] = useState(state.lang ?? '');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [error, setError] = useState('');
  // The entry the user confirmed to overwrite (reset when the language changes).
  const [confirmed, setConfirmed] = useState<EditorGlossaryTerm | null>(null);
  const existing = existingEntry(terms, state.sourceTerm, lang || null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const target = targetTerm.trim();
    if (kind !== 'forbidden' && !target) return setError(t('glossaryNeedTarget'));
    if (existing && confirmed !== existing) {
      setError('');
      return setConfirmed(existing);
    }
    onSubmit({
      sourceTerm: state.sourceTerm,
      targetTerm: target || null,
      kind,
      languageCode: lang || null,
      caseSensitive,
    });
  };
  const field =
    'rounded border border-lx-line bg-white px-1.5 py-0.5 text-lx-ink dark:bg-lx-surface-subtle';
  return (
    <form
      role="dialog"
      aria-label={t('glossaryAddTitle', { term: state.sourceTerm })}
      data-testid="glossary-quick-add"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
      className="border-b border-lx-line bg-sky-50 px-3 py-1.5 text-[12px] text-slate-800 dark:bg-sky-950/40 dark:text-slate-100"
    >
      <p className="font-medium">{t('glossaryAddTitle', { term: state.sourceTerm })}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1">
          {t('glossaryTarget')}
          <input
            autoFocus
            data-testid="glossary-target"
            className={field}
            value={targetTerm}
            onChange={(e) => setTargetTerm(e.target.value)}
          />
        </label>
        <label className="inline-flex items-center gap-1">
          {t('glossaryKind')}
          <select
            data-testid="glossary-kind"
            className={field}
            value={kind}
            onChange={(e) => setKind(e.target.value as QuickAddValue['kind'])}
          >
            <option value="required">{t('glossaryRequired')}</option>
            <option value="preferred">{t('glossaryPreferred')}</option>
            <option value="forbidden">{t('glossaryForbidden')}</option>
          </select>
        </label>
        <label className="inline-flex items-center gap-1">
          {t('glossaryLang')}
          <select
            data-testid="glossary-lang"
            className={field}
            value={lang}
            onChange={(e) => {
              setLang(e.target.value);
              setConfirmed(null);
            }}
          >
            <option value="">{t('glossaryAllLangs')}</option>
            {languages.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-1">
          <input
            type="checkbox"
            data-testid="glossary-case"
            checked={caseSensitive}
            onChange={(e) => setCaseSensitive(e.target.checked)}
          />
          {t('glossaryCase')}
        </label>
        <button
          type="submit"
          disabled={busy}
          className="rounded border border-lx-line bg-white px-2 py-0.5 text-lx-ink hover:border-lx-accent dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
        >
          {existing && confirmed === existing ? t('glossaryOverwrite') : t('glossaryAdd')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-lx-line bg-white px-2 py-0.5 text-lx-ink hover:border-lx-accent dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
        >
          {t('glossaryCancel')}
        </button>
      </div>
      {existing && (
        <p
          role={confirmed === existing ? 'alert' : undefined}
          data-testid="glossary-existing"
          className="mt-1 text-amber-800 dark:text-amber-300"
        >
          {confirmed === existing
            ? t('glossaryConfirmOverwrite', { hint: termHint(t, existing) })
            : t('glossaryExists', { hint: termHint(t, existing) })}
        </p>
      )}
      {error && (
        <p
          role="alert"
          data-testid="glossary-error"
          className="mt-1 text-rose-700 dark:text-rose-300"
        >
          {error}
        </p>
      )}
    </form>
  );
}
