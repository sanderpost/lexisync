'use client';

import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Check, ChevronDown, GitBranch, Lock, Tag } from 'lucide-react';
import { parseProjectPath } from '@/lib/editor-v2/project-routes';
import { ProjectTabBar } from '@/components/editor/project-tabs';
import { useEditorT } from '@/components/editor/use-editor-t';

/** Window event dispatched when the active ?release= context changes in-place. */
export const RELEASE_CHANGE_EVENT = 'lexisync:release-change';

export type ReleaseSummary = {
  id: string;
  name: string;
  status: 'open' | 'frozen' | 'archived' | string;
  keyCount: number;
  pinCount: number;
};

function readReleaseFromLocation(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('release')?.trim() || '';
}

/**
 * UX-04: interactive version/release context pill next to the project name in
 * the shared top navbar (e.g. ": Werk-kopie" or ": 1.0 (bevroren)").
 */
export function ProjectReleaseSwitcher({
  projectId,
  initialReleases,
}: {
  projectId: string;
  initialReleases?: ReleaseSummary[];
}) {
  const t = useEditorT();
  const pathname = usePathname() || '';
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [activeRelease, setActiveRelease] = useState('');
  const [releases, setReleases] = useState<ReleaseSummary[]>(initialReleases ?? []);
  const menuRef = useRef<HTMLDivElement>(null);

  const syncFromLocation = useCallback(() => {
    setActiveRelease(readReleaseFromLocation());
  }, []);

  useEffect(() => {
    syncFromLocation();
  }, [pathname, syncFromLocation]);

  useEffect(() => {
    const onPop = () => syncFromLocation();
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<{ release?: string }>).detail;
      setActiveRelease(
        typeof detail?.release === 'string' ? detail.release : readReleaseFromLocation(),
      );
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener(RELEASE_CHANGE_EVENT, onCustom);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener(RELEASE_CHANGE_EVENT, onCustom);
    };
  }, [syncFromLocation]);

  const fetchReleases = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/releases`);
      if (!res.ok) return;
      const body = (await res.json()) as { releases?: ReleaseSummary[] };
      if (Array.isArray(body.releases)) setReleases(body.releases);
    } catch {
      // Non-blocking: pill stays usable with Working copy & Manage releases link.
    }
  }, [projectId]);

  useEffect(() => {
    if (initialReleases) return;
    void fetchReleases();
  }, [fetchReleases, initialReleases]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activeRow = useMemo(
    () => releases.find((r) => r.name === activeRelease) ?? null,
    [releases, activeRelease],
  );
  const isFrozen = activeRow?.status === 'frozen';

  function selectWorkingCopy() {
    setOpen(false);
    setActiveRelease('');
    window.dispatchEvent(new CustomEvent(RELEASE_CHANGE_EVENT, { detail: { release: '' } }));
    const base = `/projects/${encodeURIComponent(projectId)}/translations`;
    if (pathname.startsWith(base)) {
      const params = new URLSearchParams(window.location.search);
      params.delete('release');
      const qs = params.toString();
      router.push(qs ? `${base}?${qs}` : base);
    } else {
      router.push(base);
    }
  }

  function selectRelease(name: string) {
    setOpen(false);
    setActiveRelease(name);
    window.dispatchEvent(new CustomEvent(RELEASE_CHANGE_EVENT, { detail: { release: name } }));
    const base = `/projects/${encodeURIComponent(projectId)}/translations`;
    const params = new URLSearchParams();
    params.set('release', name);
    router.push(`${base}?${params.toString()}`);
  }

  return (
    <div
      ref={menuRef}
      className="relative inline-flex shrink-0 items-center gap-1"
      data-testid="release-switcher"
    >
      <span aria-hidden="true" className="text-lx-ink-muted">
        :
      </span>
      <button
        type="button"
        data-testid="release-switcher-trigger"
        aria-label={t('releaseSwitcher.ariaLabel')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && !initialReleases) void fetchReleases();
        }}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent ${
          activeRelease
            ? isFrozen
              ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-950'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-950'
            : 'border-lx-line bg-lx-surface-subtle text-lx-ink hover:bg-lx-surface-hover'
        }`}
      >
        {activeRelease ? (
          isFrozen ? (
            <Lock size={12} aria-hidden="true" className="shrink-0" />
          ) : (
            <Tag size={12} aria-hidden="true" className="shrink-0" />
          )
        ) : (
          <GitBranch size={12} aria-hidden="true" className="shrink-0 text-lx-ink-muted" />
        )}
        <span className="max-w-[9rem] truncate">
          {activeRelease || t('releaseSwitcher.workingCopy')}
        </span>
        {activeRelease && activeRow && (
          <span className="hidden text-[10px] opacity-80 sm:inline">
            ({isFrozen ? t('releaseSwitcher.frozenTag') : t('releaseSwitcher.openTag')})
          </span>
        )}
        <ChevronDown size={12} aria-hidden="true" className="shrink-0 opacity-70" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('releaseSwitcher.menuLabel')}
          data-testid="release-switcher-menu"
          className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-lx-line bg-white p-1.5 shadow-lg dark:bg-lx-surface"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="release-switcher-working-copy"
            onClick={selectWorkingCopy}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
              !activeRelease
                ? 'bg-lx-accent-soft font-semibold text-lx-accent-text'
                : 'text-lx-ink hover:bg-lx-surface-hover'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <GitBranch size={13} aria-hidden="true" />
              {t('releaseSwitcher.workingCopy')}
            </span>
            {!activeRelease && <Check size={13} aria-hidden="true" />}
          </button>

          <div className="my-1.5 border-t border-lx-line" />
          <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-lx-ink-muted">
            {t('releaseSwitcher.releasesHeading')}
          </p>

          {releases.length === 0 ? (
            <p className="px-2.5 py-1.5 text-xs text-lx-ink-muted">
              {t('releaseSwitcher.noReleases')}
            </p>
          ) : (
            <div className="max-h-56 space-y-0.5 overflow-y-auto">
              {releases.map((r) => {
                const selected = activeRelease === r.name;
                const frozen = r.status === 'frozen';
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="menuitem"
                    data-testid={`release-switcher-item-${r.name}`}
                    onClick={() => selectRelease(r.name)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-lx-accent-soft font-semibold text-lx-accent-text'
                        : 'text-lx-ink hover:bg-lx-surface-hover'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {frozen ? (
                        <Lock
                          size={12}
                          aria-hidden="true"
                          className="shrink-0 text-sky-600 dark:text-sky-400"
                        />
                      ) : (
                        <Tag
                          size={12}
                          aria-hidden="true"
                          className="shrink-0 text-emerald-600 dark:text-emerald-400"
                        />
                      )}
                      <span className="truncate font-mono">{r.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[11px] text-lx-ink-muted">
                        {frozen
                          ? t('sourceReleases.pinsCount', { count: r.pinCount })
                          : t('sourceReleases.keysCount', { count: r.keyCount })}
                      </span>
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                          frozen
                            ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300'
                        }`}
                      >
                        {frozen ? t('sourceReleases.statusFrozen') : t('sourceReleases.statusOpen')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="my-1.5 border-t border-lx-line" />
          <Link
            href={`/projects/${encodeURIComponent(projectId)}/releases`}
            role="menuitem"
            data-testid="release-switcher-manage"
            onClick={() => setOpen(false)}
            className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-lx-accent-text hover:bg-lx-surface-hover"
          >
            {t('releaseSwitcher.manageReleases')}
          </Link>
        </div>
      )}
    </div>
  );
}

/**
 * UX-03: the shared project chrome (DashboardShell + project tab bar) lives in
 * app/projects/[projectId]/layout.tsx, so it stays mounted while switching tabs.
 * The Translations editor renders its top-bar actions into `slot` via a portal.
 */
export type ProjectChrome = {
  /** Element in the shared tab bar that receives the editor actions. */
  slot: HTMLElement | null;
};

export const ProjectChromeContext = createContext<ProjectChrome | null>(null);

/** Non-null when rendered inside the shared project layout. */
export function useProjectChrome(): ProjectChrome | null {
  return useContext(ProjectChromeContext);
}

export function ProjectLayoutChrome({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const pathname = usePathname() || '';
  const active = parseProjectPath(pathname)?.tab ?? null;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const value = useMemo<ProjectChrome>(() => ({ slot }), [slot]);
  return (
    <ProjectChromeContext.Provider value={value}>
      <div data-testid="project-layout-chrome" className="flex min-h-0 flex-col">
        <ProjectTabBar
          projectId={projectId}
          active={active}
          testId={active === 'translations' ? 'editor-topbar' : 'project-tab-header'}
          actions={<div ref={setSlot} data-project-tab-actions="" className="contents" />}
        />
        {children}
      </div>
    </ProjectChromeContext.Provider>
  );
}
