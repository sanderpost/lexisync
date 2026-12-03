'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CatalogEditor } from '@/components/catalog-editor';
import { EditorGrid, type EditorSection } from '@/components/editor/editor-grid';
import { PANE_LIMITS } from '@/lib/editor-v2/layout';
import { NL } from './copy-nl';
import { EditorRightPanel } from './editor-right-panel';
import { EditorSidebar } from './editor-sidebar';
import { EditorStatusBar, type SaveState } from './editor-statusbar';
import { EditorTopBar, type LegacyView } from './editor-topbar';
import { PaneSplitter } from './pane-splitter';
import { useCatalog, type CatalogQuery } from './use-catalog';
import { usePaneLayout } from './use-pane-layout';

const LEGACY_VIEWS: LegacyView[] = ['quality', 'intelligence', 'releases', 'stats'];

function readLegacyView(): LegacyView | null {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get('view');
  return LEGACY_VIEWS.includes(v as LegacyView) ? (v as LegacyView) : null;
}

/** True for Cmd on macOS, Ctrl elsewhere (both accepted). */
function mod(e: KeyboardEvent) {
  return (e.metaKey || e.ctrlKey) && !e.altKey;
}

/**
 * Editor v2 shell (ED-1), behind NEXT_PUBLIC_EDITOR_V2. Three panes that fill
 * the viewport below the app header: filter sidebar | grid | right panel,
 * with draggable + keyboard-resizable splitters persisted per user, a
 * compact top bar and a bottom status bar.
 *
 * The quality / intelligence / releases / stats tabs still come from the
 * legacy CatalogEditor (`?view=…`) until they get their own v2 surfaces.
 */
export function EditorShell({ projectId, userId }: { projectId: string; userId?: string | null }) {
  const [legacyView] = useState<LegacyView | null>(readLegacyView);
  if (legacyView) {
    return (
      <div data-testid="editor-v2-legacy-view">
        <div className="px-4 pt-3 sm:px-6 lg:px-8">
          <Link href={`/projects/${projectId}`} className="text-sm text-lx-accent">
            {NL.backToEditor}
          </Link>
        </div>
        <CatalogEditor projectId={projectId} initialTab={legacyView} />
      </div>
    );
  }
  return <EditorWorkspace projectId={projectId} userId={userId} />;
}

function EditorWorkspace({ projectId, userId }: { projectId: string; userId?: string | null }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [top, setTop] = useState(0);
  const { layout, update } = usePaneLayout(userId);

  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState<CatalogQuery>({
    q: '',
    namespace: '',
    status: 'all',
    language: '',
  });
  useEffect(() => {
    const q = searchInput.trim();
    if (q.length === 1) return;
    const id = window.setTimeout(
      () => setQuery((prev) => (prev.q === q ? prev : { ...prev, q })),
      250,
    );
    return () => window.clearTimeout(id);
  }, [searchInput]);

  const catalog = useCatalog(projectId, query);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [lastSaveFailed, setLastSaveFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Fill the viewport below whatever sits above the shell (app header).
  useLayoutEffect(() => {
    const measure = () => {
      const el = rootRef.current;
      if (!el) return;
      setTop(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const toggleSidebar = useCallback(
    () => update({ sidebarCollapsed: !layout.sidebarCollapsed }),
    [layout.sidebarCollapsed, update],
  );
  const togglePanel = useCallback(
    () => update({ panelCollapsed: !layout.panelCollapsed }),
    [layout.panelCollapsed, update],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!mod(e)) return;
      if (e.key.toLowerCase() === 'b' && !e.shiftKey) {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === '.') {
        e.preventDefault();
        togglePanel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSidebar, togglePanel]);

  const refLang = catalog.project?.referenceLng || catalog.languages[0]?.code || 'en';
  const langCodes = useMemo(() => {
    const codes = catalog.languages.map((l) => l.code);
    return [refLang, ...codes.filter((c) => c !== refLang)];
  }, [catalog.languages, refLang]);

  const sections = useMemo<EditorSection[]>(() => {
    const byNs = new Map<string, EditorSection>();
    for (const k of catalog.keys) {
      let s = byNs.get(k.namespace);
      if (!s) {
        s = { name: k.namespace, rows: [] };
        byNs.set(k.namespace, s);
      }
      s.rows.push({
        id: k.id,
        identifier: k.identifier,
        namespace: k.namespace,
        translations: k.translations,
        meta: k.meta,
      });
    }
    return [...byNs.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [catalog.keys]);

  async function saveCell(namespace: string, identifier: string, lang: string, value: string) {
    const key = catalog.keys.find((k) => k.namespace === namespace && k.identifier === identifier);
    setPendingSaves((n) => n + 1);
    try {
      const res = await fetch('/api/catalog', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, namespace, identifier, languageCode: lang, value }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setLastSaveFailed(false);
      if (key) catalog.patchCell(key.id, lang, value);
    } catch {
      setLastSaveFailed(true);
    } finally {
      setPendingSaves((n) => n - 1);
    }
  }

  async function publish() {
    if (!window.confirm(NL.publishConfirm)) return;
    setPublishing(true);
    setMessage('');
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, version: 'production' }),
      });
      const body = (await res.json().catch(() => ({}))) as { version?: string; error?: string };
      if (!res.ok) throw new Error(body.error || NL.publishFailed);
      setMessage(NL.published(body.version || 'production'));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : NL.publishFailed);
    } finally {
      setPublishing(false);
    }
  }

  const saveState: SaveState = pendingSaves > 0 ? 'saving' : lastSaveFailed ? 'failed' : 'idle';
  const total = catalog.page?.total ?? catalog.keys.length;

  return (
    <div
      ref={rootRef}
      data-testid="editor-v2-shell"
      className="flex flex-col overflow-hidden bg-[var(--lx-canvas)]"
      style={{ height: `calc(100dvh - ${top}px)` }}
    >
      <EditorTopBar
        projectId={projectId}
        projectName={catalog.project?.name || ''}
        search={searchInput}
        onSearchChange={setSearchInput}
        searchRef={searchRef}
        chips={langCodes
          .filter((c) => c !== refLang)
          .map((c) => (
            <span
              key={c}
              className="rounded border border-lx-line px-1.5 py-0.5 font-mono text-[11px] text-slate-600"
            >
              {c}
            </span>
          ))}
        onPublish={() => void publish()}
        publishing={publishing}
        sidebarCollapsed={layout.sidebarCollapsed}
        panelCollapsed={layout.panelCollapsed}
        onToggleSidebar={toggleSidebar}
        onTogglePanel={togglePanel}
      />
      <div className="flex min-h-0 flex-1">
        {!layout.sidebarCollapsed && (
          <>
            <aside
              id="ev2-sidebar"
              aria-label={NL.sidebarLabel}
              data-testid="editor-v2-sidebar"
              data-scroll-region="sidebar"
              className="shrink-0 overflow-y-auto border-r border-lx-line bg-white"
              style={{ width: layout.sidebarWidth }}
            >
              <EditorSidebar
                namespaces={catalog.namespaceSummary}
                namespace={query.namespace}
                onNamespaceChange={(ns) => setQuery((q) => ({ ...q, namespace: ns }))}
              />
            </aside>
            <PaneSplitter
              label={NL.resizeSidebar}
              value={layout.sidebarWidth}
              limits={PANE_LIMITS.sidebar}
              onChange={(w) => update({ sidebarWidth: w })}
              controls="ev2-sidebar"
              testId="splitter-sidebar"
            />
          </>
        )}
        <section
          id="editor-main"
          aria-label="Editor"
          tabIndex={-1}
          data-testid="editor-v2-grid-area"
          className="flex min-h-0 min-w-0 flex-1 flex-col bg-white outline-none"
        >
          {catalog.error && !catalog.project ? (
            <p role="alert" className="p-4 text-sm text-rose-600">
              {NL.loadFailed}: {catalog.error}
            </p>
          ) : catalog.loading && !catalog.project ? (
            <p role="status" className="p-4 text-sm text-slate-500">
              {NL.loading}
            </p>
          ) : sections.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">{NL.noKeys}</p>
          ) : (
            <EditorGrid
              fill
              sections={sections}
              visibleLangs={langCodes}
              refLang={refLang}
              density="compact"
              hasMore={!!catalog.page?.nextCursor}
              loadingMore={catalog.loadingMore}
              onEndReached={() => void catalog.loadMore()}
              onSaveCell={(identifier, lang, value, ns) =>
                void saveCell(ns ?? '', identifier, lang, value)
              }
            />
          )}
        </section>
        {!layout.panelCollapsed && (
          <>
            <PaneSplitter
              label={NL.resizePanel}
              value={layout.panelWidth}
              limits={PANE_LIMITS.panel}
              onChange={(w) => update({ panelWidth: w })}
              invert
              controls="ev2-panel"
              testId="splitter-panel"
            />
            <aside
              id="ev2-panel"
              aria-label={NL.panelLabel}
              data-testid="editor-v2-panel"
              data-scroll-region="panel"
              className="shrink-0 overflow-y-auto border-l border-lx-line bg-white"
              style={{ width: layout.panelWidth }}
            >
              <EditorRightPanel />
            </aside>
          </>
        )}
      </div>
      <EditorStatusBar
        saveState={saveState}
        selectionCount={0}
        message={message}
        extra={NL.keysShown(catalog.keys.length, total)}
      />
    </div>
  );
}
