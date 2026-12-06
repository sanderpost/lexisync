'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluralView } from '@/lib/editor-v2/plurals';
import type { VariantView } from '@/lib/editor-v2/variants';

export type CatalogLang = { code: string; name: string; isSource: boolean };

export type CellMeta = {
  origin?: string;
  stale?: boolean;
  reviewStatus?: string;
  contentStatus?: string;
  currentRevisionId?: string | null;
  basedOnSourceRevisionId?: string | null;
};

export type CatalogKey = {
  id: string;
  identifier: string;
  namespace: string;
  translations: Record<string, string>;
  meta: Record<string, CellMeta>;
  /** Key metadata (ED-7). */
  description?: string | null;
  maxLength?: number | null;
  tags?: string[];
  /** ED-12: size of the duplicate-source group (0 = unique). */
  duplicates?: number;
  /** ED-14: set on the view key of a plural group (projectPlurals). */
  plural?: PluralView<CatalogKey>;
  /** ED-15: set on the row key of a gender variant group (projectVariants). */
  variant?: VariantView<CatalogKey>;
  /** ED-17: open comments per language ('' = about the whole key). */
  openComments?: Record<string, number>;
  /** ED-14: a plural form that does not exist yet (created on save). */
  isNew?: boolean;
};

export type KeyMetaPatch = Pick<CatalogKey, 'description' | 'maxLength' | 'tags'>;
/** Local key patch: metadata (ED-7) and/or open comment counts (ED-17). */
export type KeyPatch = Partial<KeyMetaPatch> & Pick<CatalogKey, 'openComments'>;

export type CatalogQuery = {
  q: string;
  namespace: string;
  status: string;
  language: string;
  /** ED-6 flags (AND), only with a language. */
  flags?: string[];
};

export type CatalogPage = {
  limit: number;
  nextCursor: string | null;
  total: number;
};

type ApiKey = {
  id: string;
  identifier: string;
  translations: Record<string, string>;
  meta?: Record<string, CellMeta>;
  description?: string | null;
  maxLength?: number | null;
  tags?: string[];
  duplicates?: number;
  openComments?: Record<string, number>;
};

type ApiResponse = {
  project: { id: string; name: string; referenceLng: string };
  languages: CatalogLang[];
  namespaces: { name: string; keys: ApiKey[] }[];
  namespaceSummary?: { name: string; keyCount: number }[];
  page?: CatalogPage;
  error?: string;
};

export const CATALOG_PAGE_SIZE = 100;

function flatten(data: ApiResponse): CatalogKey[] {
  const out: CatalogKey[] = [];
  for (const ns of data.namespaces || []) {
    for (const k of ns.keys) {
      out.push({
        id: k.id,
        identifier: k.identifier,
        namespace: ns.name,
        translations: k.translations || {},
        meta: k.meta || {},
        description: k.description ?? null,
        maxLength: k.maxLength ?? null,
        tags: k.tags || [],
        duplicates: k.duplicates ?? 0,
        ...(k.openComments ? { openComments: k.openComments } : {}),
      });
    }
  }
  return out;
}

export function buildCatalogParams(
  projectId: string,
  query: CatalogQuery,
  cursor?: string | null,
  limit = CATALOG_PAGE_SIZE,
): URLSearchParams {
  const params = new URLSearchParams({ projectId, limit: String(limit) });
  if (query.q) params.set('q', query.q);
  if (query.namespace) params.set('namespace', query.namespace);
  if (query.status && query.status !== 'all') params.set('status', query.status);
  if (query.language) params.set('language', query.language);
  if (query.flags?.length) params.set('flags', query.flags.join(','));
  // Filtered pages still carry every language's values (ED-6).
  if (query.language) params.set('include', 'all');
  if (cursor) params.set('cursor', cursor);
  // ED-12: duplicate-source group sizes for the badge.
  params.set('dups', '1');
  return params;
}

/**
 * Editor v2 data hook: first page on query change, cursor paging via
 * loadMore, and local patching after saves. Uses the existing /api/catalog
 * pagination contract.
 */
export function useCatalog(projectId: string, query: CatalogQuery) {
  const [project, setProject] = useState<ApiResponse['project'] | null>(null);
  const [languages, setLanguages] = useState<CatalogLang[]>([]);
  const [keys, setKeys] = useState<CatalogKey[]>([]);
  const [namespaceSummary, setNamespaceSummary] = useState<{ name: string; keyCount: number }[]>(
    [],
  );
  const [page, setPage] = useState<CatalogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const loadingMoreRef = useRef(false);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/catalog?${buildCatalogParams(projectId, query).toString()}`);
      const data = (await res.json().catch(() => ({}))) as ApiResponse;
      if (id !== requestId.current) return;
      if (!res.ok) {
        setError(data.error || `HTTP ${res.status}`);
        return;
      }
      setProject(data.project);
      setLanguages(data.languages || []);
      setNamespaceSummary(data.namespaceSummary || []);
      setKeys(flatten(data));
      setPage(data.page ?? null);
    } catch (e) {
      if (id === requestId.current) setError(e instanceof Error ? e.message : 'Network error');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [projectId, query]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    const cursor = page?.nextCursor;
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const id = requestId.current;
    try {
      const res = await fetch(
        `/api/catalog?${buildCatalogParams(projectId, query, cursor).toString()}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as ApiResponse;
      if (id !== requestId.current) return;
      setKeys((prev) => {
        const seen = new Set(prev.map((k) => k.id));
        return [...prev, ...flatten(data).filter((k) => !seen.has(k.id))];
      });
      setPage(data.page ?? null);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [page, projectId, query]);

  /** Patch one (key, language) locally after a save. */
  const patchCell = useCallback(
    (keyId: string, lang: string, value: string, meta?: Partial<CellMeta>) => {
      setKeys((prev) =>
        prev.map((k) =>
          k.id !== keyId
            ? k
            : {
                ...k,
                translations: { ...k.translations, [lang]: value },
                meta: meta ? { ...k.meta, [lang]: { ...k.meta[lang], ...meta } } : k.meta,
              },
        ),
      );
    },
    [],
  );

  /** ED-14: a key created by a save (a new plural form) joins the loaded keys. */
  const addKey = useCallback((key: CatalogKey) => {
    setKeys((prev) => (prev.some((k) => k.id === key.id) ? prev : [...prev, key]));
  }, []);

  /** Patch a key's metadata locally after a save. */
  const patchKey = useCallback((keyId: string, patch: KeyPatch) => {
    setKeys((prev) => prev.map((k) => (k.id === keyId ? { ...k, ...patch } : k)));
  }, []);

  return {
    project,
    languages,
    keys,
    namespaceSummary,
    page,
    loading,
    loadingMore,
    error,
    reload,
    loadMore,
    patchCell,
    patchKey,
    addKey,
  };
}
