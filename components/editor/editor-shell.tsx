'use client';

import { CatalogEditor } from '@/components/catalog-editor';

// Shell orchestrates URL state + data for the new editor. For now it delegates
// to the legacy CatalogEditor to keep behavior identical while the incremental
// decomposition (toolbar/grid/inspector) lands. Feature-flagged via
// NEXT_PUBLIC_EDITOR_V2 in the project page.
export function EditorShell({ projectId }: { projectId: string }) {
  return (
    <>
      <a
        href="#editor-main"
        data-testid="editor-skip-link"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to editor content
      </a>
      <main
        id="editor-main"
        data-testid="editor-main"
        tabIndex={-1}
        className="outline-none"
        aria-label="Editor"
        aria-live="polite"
      >
        <CatalogEditor projectId={projectId} />
      </main>
    </>
  );
}
