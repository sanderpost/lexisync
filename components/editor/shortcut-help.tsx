'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { SHORTCUTS, formatCombo, isSingleKey, searchShortcuts } from '@/lib/editor-v2/shortcuts';
import { shortcutGroupLabel, shortcutLabel, spaceKeyName } from '@/lib/editor-v2/i18n/format';
import { useEditorT } from './use-editor-t';

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
}

/** "?" help overlay (ED-3): generated from the shortcut registry, searchable. */
export function ShortcutHelp({
  onClose,
  singleKeys,
}: {
  onClose: () => void;
  singleKeys: boolean;
}) {
  const t = useEditorT();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const mac = isMacPlatform();
  const list = useMemo(
    () =>
      searchShortcuts(query, {
        label: (d) => shortcutLabel(t, d.id),
        group: (g) => shortcutGroupLabel(t, g),
      }),
    [query, t],
  );
  const groups = useMemo(() => [...new Set(list.map((s) => s.group))], [list]);
  useEffect(() => input.current?.focus(), []);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('help')}
      data-testid="shortcut-help"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/30 p-8 dark:bg-slate-950/70"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-full w-full max-w-xl overflow-y-auto rounded-lg border border-lx-line bg-white p-4 shadow-xl dark:bg-lx-surface">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-sm font-semibold">{t('help')}</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-slate-500 dark:text-slate-400"
          >
            {t('helpClose')}
          </button>
        </div>
        <input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('helpSearch')}
          aria-label={t('helpSearch')}
          data-testid="shortcut-help-search"
          className="mb-3 w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
        />
        {!singleKeys && (
          <p className="mb-2 text-xs text-amber-700 dark:text-amber-300">{t('helpSingleOff')}</p>
        )}
        {list.length === 0 && (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('helpEmpty')}</p>
        )}
        {groups.map((g) => (
          <section key={g} className="mb-3">
            <h3 className="mb-1 text-xs font-medium uppercase text-slate-500 dark:text-slate-400">
              {shortcutGroupLabel(t, g)}
            </h3>
            <ul className="space-y-0.5 text-sm">
              {list
                .filter((s) => s.group === g)
                .map((s) => (
                  <li
                    key={s.id}
                    data-testid="shortcut-help-row"
                    data-id={s.id}
                    className={`flex items-center gap-2 ${
                      !singleKeys && s.keys.every(isSingleKey) ? 'opacity-50' : ''
                    }`}
                  >
                    <span className="flex-1">{shortcutLabel(t, s.id)}</span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      {t(`shortcutModes.${s.mode}`)}
                    </span>
                    {s.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-slate-300 bg-slate-50 dark:border-lx-line-strong dark:bg-lx-surface-subtle px-1 font-mono text-[11px]"
                      >
                        {formatCombo(k, mac, spaceKeyName(t))}
                      </kbd>
                    ))}
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
