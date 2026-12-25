'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  emptyAddKeyForm,
  validateAddKey,
  type AddKeyField,
  type AddKeyForm,
  type AddKeyRequest,
} from '@/lib/editor-v2/add-key';
import { useEditorT } from './use-editor-t';

/**
 * ED-21: "Key toevoegen" dialog. Fully keyboard operable: focus starts in
 * the key field, Enter submits from single-line fields, Ctrl/Cmd+Enter from
 * the text areas, Esc cancels and Tab stays inside the dialog.
 */
export function AddKeyDialog({
  namespaces,
  defaultNamespace,
  sourceLang,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  namespaces: string[];
  defaultNamespace: string;
  sourceLang: string;
  busy: boolean;
  error: string;
  onSubmit: (body: AddKeyRequest, source: string) => void;
  onCancel: () => void;
}) {
  const t = useEditorT();
  const [form, setForm] = useState<AddKeyForm>(() => emptyAddKeyForm(defaultNamespace));
  const [invalid, setInvalid] = useState<{ field: AddKeyField; message: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const fieldRefs = useRef<Partial<Record<AddKeyField, HTMLElement | null>>>({});

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const set = (k: keyof AddKeyForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = () => {
    if (busy) return;
    const r = validateAddKey(form);
    if (!r.ok) {
      setInvalid({ field: r.field, message: t(`addKeyErrors.${r.error}`) });
      fieldRefs.current[r.field]?.focus();
      return;
    }
    setInvalid(null);
    onSubmit(r.body, r.source);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || (tag === 'TEXTAREA' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        submit();
      }
      return;
    }
    if (e.key === 'Tab') {
      const items = [
        ...(rootRef.current?.querySelectorAll<HTMLElement>(
          'input, textarea, button:not(:disabled)',
        ) ?? []),
      ];
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const message = invalid?.message || error;
  const describedBy = (f: AddKeyField) => (invalid?.field === f ? 'ev2-add-key-error' : undefined);
  const label = 'block text-xs font-medium text-slate-600 dark:text-slate-300';
  const input =
    'mt-0.5 h-8 w-full rounded border border-lx-line bg-white px-2 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500';
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/30 pt-[12vh] dark:bg-slate-950/70">
      <div
        ref={rootRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ev2-add-key-title"
        data-testid="add-key-dialog"
        onKeyDown={onKeyDown}
        className="w-full max-w-md space-y-3 rounded-lg border border-lx-line bg-white p-4 shadow-xl dark:bg-lx-surface"
      >
        <h2 id="ev2-add-key-title" className="text-sm font-semibold text-lx-ink">
          {t('addKeyTitle')}
        </h2>
        <label className={label}>
          {t('addKeyIdentifier')}
          <input
            ref={(el) => {
              firstRef.current = el;
              fieldRefs.current.identifier = el;
            }}
            value={form.identifier}
            onChange={(e) => set('identifier')(e.target.value)}
            placeholder="home.title"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid?.field === 'identifier' || undefined}
            aria-describedby={describedBy('identifier')}
            data-testid="add-key-identifier"
            className={`${input} font-mono`}
          />
        </label>
        <label className={label}>
          {t('addKeyNamespace')}
          <input
            ref={(el) => {
              fieldRefs.current.namespace = el;
            }}
            value={form.namespace}
            onChange={(e) => set('namespace')(e.target.value)}
            list="ev2-add-key-namespaces"
            autoComplete="off"
            aria-invalid={invalid?.field === 'namespace' || undefined}
            aria-describedby={describedBy('namespace')}
            data-testid="add-key-namespace"
            className={input}
          />
          <datalist id="ev2-add-key-namespaces">
            {namespaces.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <label className={label}>
          {t('addKeyDescription')}
          <textarea
            ref={(el) => {
              fieldRefs.current.description = el;
            }}
            value={form.description}
            onChange={(e) => set('description')(e.target.value)}
            rows={2}
            aria-invalid={invalid?.field === 'description' || undefined}
            aria-describedby={describedBy('description')}
            data-testid="add-key-description"
            className="mt-0.5 w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
          />
        </label>
        <label className={label}>
          {t('addKeyMaxLength')}
          <input
            ref={(el) => {
              fieldRefs.current.maxLength = el;
            }}
            value={form.maxLength}
            onChange={(e) => set('maxLength')(e.target.value)}
            inputMode="numeric"
            aria-invalid={invalid?.field === 'maxLength' || undefined}
            aria-describedby={describedBy('maxLength')}
            data-testid="add-key-maxlength"
            className={`${input} w-28`}
          />
        </label>
        <label className={label}>
          {t('addKeySource', { lang: sourceLang })}
          <textarea
            value={form.source}
            onChange={(e) => set('source')(e.target.value)}
            rows={2}
            data-testid="add-key-source"
            className="mt-0.5 w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
          />
        </label>
        {message && (
          <p
            id="ev2-add-key-error"
            role="alert"
            className="text-xs text-rose-600 dark:text-rose-400"
          >
            {message}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('addKeyHint')}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              data-testid="add-key-cancel"
              className="h-7 rounded border border-lx-line px-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-lx-surface-hover"
            >
              {t('addKeyCancel')}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy}
              aria-busy={busy}
              data-testid="add-key-submit"
              className="h-7 rounded bg-lx-accent px-3 text-sm font-medium text-lx-accent-ink disabled:opacity-50"
            >
              {busy ? t('addKeyBusy') : t('addKeySubmit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
