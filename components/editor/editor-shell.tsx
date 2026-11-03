'use client';

import { CatalogEditor } from '@/components/catalog-editor';

// Shell orchestrates URL state + data for the new editor. For now it delegates
// to the legacy CatalogEditor to keep behavior identical while the incremental
// decomposition (toolbar/grid/inspector) lands. Feature-flagged via
// NEXT_PUBLIC_EDITOR_V2 in the project page.
export function EditorShell({ projectId }: { projectId: string }) {
  return <CatalogEditor projectId={projectId} />;
}