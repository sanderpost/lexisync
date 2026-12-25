'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ACCENT_CHANGE_EVENT,
  ACCENT_IDS,
  ACCENT_STORAGE_KEY,
  DEFAULT_ACCENT,
  readAccentPreference,
  setAccentPreference,
  type AccentPreference,
} from '@/lib/theme';

/** Swatch preview colors (light-mode accent of each option). */
export const ACCENT_SWATCH_COLORS: Record<AccentPreference, string> = {
  lavender: '#6d28d9',
  emerald: '#047857',
  amber: '#b45309',
  blue: '#1d4ed8',
  monochrome: '#18181b',
};

const ACCENT_DEFAULT_LABELS: Record<AccentPreference, string> = {
  lavender: 'Lavender',
  emerald: 'Emerald',
  amber: 'Amber',
  blue: 'Blue',
  monochrome: 'Monochrome',
};

/**
 * UI-12: five accent swatches (radiogroup) persisted in localStorage `lexisync.accent`.
 * Used in the profile menu of the dashboard shell and on the Profile → Appearance card.
 */
export function AccentPicker({ testIdPrefix = 'accent-option' }: { testIdPrefix?: string }) {
  const { t } = useTranslation('auth');
  const [accent, setAccent] = useState<AccentPreference>(DEFAULT_ACCENT);
  const refs = useRef<Partial<Record<AccentPreference, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setAccent(readAccentPreference());
    const sync = () => setAccent(readAccentPreference());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === ACCENT_STORAGE_KEY) sync();
    };
    window.addEventListener(ACCENT_CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ACCENT_CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  function choose(next: AccentPreference) {
    setAccent(next);
    setAccentPreference(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = ACCENT_IDS.length;
    let target = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target = (index + 1) % count;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target = (index - 1 + count) % count;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = count - 1;
    if (target < 0) return;
    e.preventDefault();
    const next = ACCENT_IDS[target];
    choose(next);
    refs.current[next]?.focus();
  }

  const heading = t('accent.heading', { defaultValue: 'Accent color' });

  return (
    <div data-testid={`${testIdPrefix}-group`}>
      <p className="mb-1.5 text-xs font-medium text-lx-ink-muted">{heading}</p>
      <div role="radiogroup" aria-label={heading} className="flex items-center gap-2">
        {ACCENT_IDS.map((id, index) => {
          const selected = accent === id;
          const label = t(`accent.${id}`, { defaultValue: ACCENT_DEFAULT_LABELS[id] });
          return (
            <button
              key={id}
              ref={(el) => {
                refs.current[id] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              title={label}
              tabIndex={selected ? 0 : -1}
              data-testid={`${testIdPrefix}-${id}`}
              onClick={() => choose(id)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent focus-visible:ring-offset-2 focus-visible:ring-offset-lx-surface ${
                selected
                  ? 'border-lx-ink ring-2 ring-lx-ink ring-offset-1 ring-offset-lx-surface'
                  : 'border-lx-line-strong hover:border-lx-ink-muted'
              }`}
            >
              <span
                aria-hidden
                className="flex h-5 w-5 items-center justify-center rounded-full border border-black/10"
                style={{ backgroundColor: ACCENT_SWATCH_COLORS[id] }}
              >
                {selected && <Check size={12} strokeWidth={3} className="text-white" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
