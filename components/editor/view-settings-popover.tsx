'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  dropLang,
  moveLang,
  sourcePlusOne,
  toggleLang,
  type ViewSettings,
} from '@/lib/editor-v2/view-settings';
import { NL } from './copy-nl';

type Lang = { code: string; name: string };

/**
 * Weergave popover (ED-5). Opened from the toolbar or Cmd/Ctrl+,. Languages
 * can be reordered by drag or keyboard (Alt+ArrowUp/Down on a row, or the
 * ↑ ↓ buttons); the source is pinned on top.
 */
export function ViewSettingsPopover({
  view,
  onChange,
  onClose,
  source,
  targets,
  visible,
}: {
  view: ViewSettings;
  onChange: (next: ViewSettings) => void;
  onClose: () => void;
  source: Lang;
  /** All project target languages (source excluded). */
  targets: Lang[];
  /** Currently visible targets in display order. */
  visible: string[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [presetLang, setPresetLang] = useState(visible[0] || targets[0]?.code || '');

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input, button')?.focus();
  }, []);

  const byCode = new Map(targets.map((t) => [t.code, t]));
  const ordered = [...visible, ...targets.map((t) => t.code).filter((c) => !visible.includes(c))];

  const setLangs = (langs: string[]) => onChange({ ...view, langs });
  const set = <K extends keyof ViewSettings>(k: K, v: ViewSettings[K]) =>
    onChange({ ...view, [k]: v });

  function onRowKey(e: React.KeyboardEvent, code: string) {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    if (!visible.includes(code)) return;
    e.preventDefault();
    setLangs(moveLang(visible, code, e.key === 'ArrowUp' ? -1 : 1));
  }

  function onDrop(e: DragEvent, before: string | null) {
    e.preventDefault();
    if (dragging) setLangs(dropLang(visible, dragging, before));
    setDragging(null);
  }

  const check = (k: keyof ViewSettings, label: string, testId: string) => (
    <label className="flex items-center gap-2 py-0.5">
      <input
        type="checkbox"
        checked={view[k] as boolean}
        onChange={(e) => set(k, e.target.checked as never)}
        data-testid={testId}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-label={NL.view}
      data-testid="view-settings"
      className="absolute right-0 top-9 z-50 max-h-[80vh] w-80 overflow-y-auto rounded-lg border border-lx-line bg-white p-3 text-sm shadow-xl"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <h2 className="mb-1 font-semibold text-lx-ink">{NL.view}</h2>
      <p className="mb-1 text-xs text-slate-500">{NL.viewLangsHint}</p>
      <ul className="mb-2 rounded border border-lx-line" aria-label={NL.viewLangs}>
        <li className="flex items-center gap-2 border-b border-lx-line bg-slate-50 px-2 py-1">
          <span className="w-10 font-mono text-xs">{source.code}</span>
          <span className="flex-1 text-xs text-slate-500">{NL.viewSourcePinned}</span>
        </li>
        {ordered.map((code) => {
          const isVisible = visible.includes(code);
          return (
            <li
              key={code}
              draggable={isVisible}
              tabIndex={0}
              data-testid="view-lang-row"
              data-lang={code}
              aria-label={`${code} ${isVisible ? NL.viewVisible : NL.viewHidden}`}
              onKeyDown={(e) => onRowKey(e, code)}
              onDragStart={() => setDragging(code)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => onDrop(e, code)}
              className="flex items-center gap-2 border-b border-lx-line px-2 py-1 last:border-b-0 focus:outline focus:outline-2 focus:outline-lx-accent"
            >
              <input
                type="checkbox"
                checked={isVisible}
                onChange={() => setLangs(toggleLang(visible, code))}
                aria-label={`${code} ${NL.viewVisible}`}
                data-testid="view-lang-toggle"
              />
              <span className="w-10 font-mono text-xs">{code}</span>
              <span className="flex-1 truncate text-xs text-slate-600">
                {byCode.get(code)?.name || code}
              </span>
              {isVisible && (
                <>
                  <button
                    type="button"
                    aria-label={`${code} ${NL.viewMoveUp}`}
                    onClick={() => setLangs(moveLang(visible, code, -1))}
                    className="px-1 text-slate-500 hover:text-lx-ink"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={`${code} ${NL.viewMoveDown}`}
                    onClick={() => setLangs(moveLang(visible, code, 1))}
                    className="px-1 text-slate-500 hover:text-lx-ink"
                  >
                    ↓
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="space-y-0.5">
        {check('showEmpty', NL.viewShowEmpty, 'view-showEmpty')}
        {check('showSource', NL.viewShowSource, 'view-showSource')}
        {check('collapse', NL.viewCollapse, 'view-collapse')}
        {check('meta', NL.viewMeta, 'view-meta')}
        {check('clamp', NL.viewClamp, 'view-clamp')}
        {check('chrome', NL.viewChrome, 'view-chrome')}
        {check('group', NL.viewGroup, 'view-group')}
        {check('singleKeys', NL.viewSingleKeys, 'view-singleKeys')}
      </div>
      <fieldset className="mt-2">
        <legend className="text-xs font-medium text-slate-600">{NL.viewDensity}</legend>
        <div className="flex gap-3">
          {(['compact', 'comfortable'] as const).map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input
                type="radio"
                name="ev2-density"
                checked={view.density === d}
                onChange={() => set('density', d)}
                data-testid={`view-density-${d}`}
              />
              {d === 'compact' ? NL.viewCompact : NL.viewComfortable}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-2">
        <legend className="text-xs font-medium text-slate-600">{NL.viewEnter}</legend>
        {(['nextKey', 'nextRow'] as const).map((v) => (
          <label key={v} className="flex items-center gap-1">
            <input
              type="radio"
              name="ev2-enter"
              checked={view.enter === v}
              onChange={() => set('enter', v)}
              data-testid={`view-enter-${v}`}
            />
            {v === 'nextKey' ? NL.viewEnterNextKey : NL.viewEnterNextRow}
          </label>
        ))}
      </fieldset>
      <div className="mt-3 flex items-center gap-2 border-t border-lx-line pt-2">
        <select
          value={presetLang}
          onChange={(e) => setPresetLang(e.target.value)}
          aria-label={NL.presetPickLang}
          className="rounded border border-lx-line px-1 py-1 text-xs"
          data-testid="preset-lang"
        >
          {targets.map((t) => (
            <option key={t.code} value={t.code}>
              {t.code}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!presetLang}
          onClick={() => onChange(sourcePlusOne(view, presetLang))}
          data-testid="preset-apply"
          className="flex-1 rounded border border-lx-line px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
        >
          {NL.presetSourcePlusOne}
        </button>
      </div>
    </div>
  );
}

/**
 * Language picker for the "Alleen bron + een doeltaal" preset (shortcut 1).
 */
export function PresetLanguagePicker({
  targets,
  onPick,
  onClose,
}: {
  targets: Lang[];
  onPick: (code: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus();
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={NL.presetPickLang}
      data-testid="preset-picker"
      className="absolute right-0 top-9 z-50 w-56 rounded-lg border border-lx-line bg-white p-2 text-sm shadow-xl"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <p className="mb-1 text-xs text-slate-500">{NL.presetPickLang}</p>
      <ul>
        {targets.map((t) => (
          <li key={t.code}>
            <button
              type="button"
              onClick={() => onPick(t.code)}
              className="flex w-full gap-2 rounded px-2 py-1 text-left hover:bg-slate-50 focus:bg-slate-100"
            >
              <span className="w-10 font-mono text-xs">{t.code}</span>
              <span className="truncate text-xs">{t.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
