'use client';

import { useEffect } from 'react';
import { useEditorT } from './use-editor-t';

export type PropagateOther = {
  keyId: string;
  identifier: string;
  namespace: string;
  value: string;
};

export type PropagateOfferState = {
  fromKeyId: string;
  lang: string;
  value: string;
  /** Empty in this language: applied on yes. */
  empty: PropagateOther[];
  /** A different translation: only when ticked. */
  different: PropagateOther[];
  chosen: ReadonlySet<string>;
};

/**
 * ED-12 inline offer after a save: "Ook toepassen op n andere keys?"
 * Enter = yes, Esc = no (captured before the grid sees the key).
 */
export function PropagateOffer({
  offer,
  onToggle,
  onYes,
  onNo,
}: {
  offer: PropagateOfferState;
  onToggle: (keyId: string) => void;
  onYes: () => void;
  onNo: () => void;
}) {
  const t = useEditorT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el?.closest?.('textarea, [contenteditable="true"]') ||
        (el?.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox');
      if (typing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        onYes();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onNo();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onYes, onNo]);
  return (
    <div
      role="group"
      aria-label={t('propagateQuestion', { count: offer.empty.length })}
      data-testid="propagate-offer"
      className="border-b border-lx-line bg-amber-50 px-3 py-1.5 text-[12px] text-slate-800 dark:bg-amber-950/50 dark:text-amber-100"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{t('propagateQuestion', { count: offer.empty.length })}</span>
        <button
          type="button"
          onClick={onYes}
          className="rounded border border-lx-line bg-white px-2 py-0.5 text-lx-ink hover:border-lx-accent dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
        >
          {t('propagateYes')}
        </button>
        <button
          type="button"
          onClick={onNo}
          className="rounded border border-lx-line bg-white px-2 py-0.5 text-lx-ink hover:border-lx-accent dark:bg-lx-surface dark:hover:bg-lx-surface-hover"
        >
          {t('propagateNo')}
        </button>
      </div>
      {offer.different.length > 0 && (
        <fieldset className="mt-1">
          <legend className="text-[11px] text-slate-600 dark:text-amber-200/80">
            {t('propagateDifferent')}
          </legend>
          {offer.different.map((d) => (
            <label key={d.keyId} className="mr-3 inline-flex items-center gap-1">
              <input
                type="checkbox"
                data-testid="propagate-overwrite"
                checked={offer.chosen.has(d.keyId)}
                onChange={() => onToggle(d.keyId)}
              />
              <span className="font-mono">{d.identifier}</span>
              <span className="text-slate-500 dark:text-amber-200/70">({d.value})</span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
