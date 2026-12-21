'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';

/** One entry in the settings sidebar. */
export interface SettingsSectionDef {
  key: string;
  label: string;
  icon: ReactNode;
  /** Group heading; sections without a group sit at the top without a heading. */
  group?: string;
}

/** The requested section if it exists (and is visible), otherwise the first one. */
export function resolveSettingsSection(
  requested: string | null | undefined,
  sections: readonly SettingsSectionDef[],
): string {
  if (requested && sections.some((s) => s.key === requested)) return requested;
  return sections[0]?.key ?? '';
}

function readSectionFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('section');
}

/**
 * Active settings section synced with `?section=<key>`. Navigation uses
 * router.push so back/forward work; Next.js scrolls a pushed route to the top.
 */
export function useSettingsSection(
  sections: readonly SettingsSectionDef[],
  initial: string | null | undefined,
  basePath: string,
) {
  const router = useRouter();
  const [active, setActive] = useState(() => resolveSettingsSection(initial, sections));
  const keys = sections.map((s) => s.key).join('|');

  useEffect(() => {
    setActive(resolveSettingsSection(initial, sections));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, keys]);

  useEffect(() => {
    const onPop = () => setActive(resolveSettingsSection(readSectionFromLocation(), sections));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);

  const select = useCallback(
    (key: string) => {
      const next = resolveSettingsSection(key, sections);
      setActive(next);
      router.push(basePath + '?section=' + encodeURIComponent(next));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, basePath, keys],
  );

  return [active, select] as const;
}

function groupSections(sections: readonly SettingsSectionDef[]) {
  const groups: { name?: string; items: SettingsSectionDef[] }[] = [];
  for (const s of sections) {
    const last = groups[groups.length - 1];
    if (last && last.name === s.group) last.items.push(s);
    else groups.push({ name: s.group, items: [s] });
  }
  return groups;
}

/**
 * GitHub-style two-column settings shell: grouped vertical nav on the left
 * (a select on narrow screens) and only the active section on the right.
 */
export function SettingsLayout(props: {
  title: string;
  titleId: string;
  navLabel: string;
  mobileLabel: string;
  sections: readonly SettingsSectionDef[];
  active: string;
  onSelect: (key: string) => void;
  children: ReactNode;
  testId?: string;
}) {
  const { sections, active, onSelect } = props;
  const current = sections.find((s) => s.key === active) ?? sections[0];
  const groups = groupSections(sections);
  const selectId = props.titleId + '-section-select';

  return (
    <div
      data-testid={props.testId ?? 'settings-layout'}
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6 lg:flex-row lg:gap-8 lg:p-8"
    >
      <aside className="lg:w-60 lg:shrink-0">
        <h1 id={props.titleId} className="mb-4 text-2xl font-bold text-lx-ink">
          {props.title}
        </h1>
        <div className="lg:hidden">
          <label
            htmlFor={selectId}
            className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            {props.mobileLabel}
          </label>
          <select
            id={selectId}
            data-testid="settings-section-select"
            value={current?.key ?? ''}
            onChange={(e) => onSelect(e.target.value)}
            className="w-full rounded-lg border border-lx-line bg-white px-3 py-2 text-sm text-lx-ink dark:bg-lx-surface"
          >
            {groups.map((g, gi) =>
              g.name ? (
                <optgroup key={g.name + gi} label={g.name}>
                  {g.items.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ) : (
                g.items.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))
              ),
            )}
          </select>
        </div>
        <nav aria-label={props.navLabel} data-testid="settings-nav" className="hidden lg:block">
          {groups.map((g, gi) => (
            <div
              key={(g.name ?? 'top') + gi}
              className={gi > 0 ? 'mt-3 border-t border-lx-line pt-3' : ''}
            >
              {g.name && (
                <p className="mb-1 px-3 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {g.name}
                </p>
              )}
              <ul className="space-y-0.5">
                {g.items.map((s) => {
                  const isActive = s.key === current?.key;
                  return (
                    <li key={s.key} className="relative">
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute -left-2 top-1.5 bottom-1.5 w-1 rounded-full bg-lx-accent"
                        />
                      )}
                      <button
                        type="button"
                        data-testid={'settings-nav-' + s.key}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => onSelect(s.key)}
                        className={
                          'flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm ' +
                          (isActive
                            ? 'bg-slate-100 font-semibold text-lx-ink dark:bg-slate-800'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')
                        }
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center text-slate-600 dark:text-slate-400">
                          {s.icon}
                        </span>
                        {s.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <section
        data-testid="settings-content"
        data-section={current?.key}
        aria-labelledby={props.titleId + '-section-title'}
        className="min-w-0 flex-1"
      >
        <h2
          id={props.titleId + '-section-title'}
          className="mb-6 border-b border-lx-line pb-3 text-xl font-semibold text-lx-ink"
        >
          {current?.label}
        </h2>
        {props.children}
      </section>
    </div>
  );
}
