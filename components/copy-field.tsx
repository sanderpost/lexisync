'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function CopyField({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const { t } = useTranslation();

  async function copy() {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div>
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">{label}</p>
      <div className="flex gap-2">
        <code
          className={`flex-1 text-sm bg-slate-50 dark:bg-lx-surface-subtle border border-slate-200 dark:border-lx-line rounded-lg px-3 py-2 break-all ${
            mono ? 'font-mono' : ''
          }`}
        >
          {value || '—'}
        </code>
        <button
          type="button"
          onClick={copy}
          disabled={!value}
          className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-lx-line text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-lx-surface-hover disabled:opacity-40"
        >
          {copied ? (
            <Check size={16} className="text-emerald-600 dark:text-emerald-300" />
          ) : (
            <Copy size={16} />
          )}
          {copied ? t('copied', { defaultValue: 'Copied' }) : t('copy', { defaultValue: 'Copy' })}
        </button>
      </div>
    </div>
  );
}
