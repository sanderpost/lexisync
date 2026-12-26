'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PluralView } from '@/lib/editor-v2/plurals';
import type { VariantView } from '@/lib/editor-v2/variants';
import { bumpNamespaceSummary, insertKeySorted } from '@/lib/editor-v2/add-key';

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
  /** P2-12: only the keys of this task. */
  task?: string;
  /** UX-04: filter by open release or load frozen release hotfix pins. */
  release?: string;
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

export type CatalogRelease = { id: string; name: string; status: string };

type ApiResponse = {
  project: { id: string; name: string; referenceLng: string };
  release?: CatalogRelease | null;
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
  if (query.task) params.set('task', query.task);
  if (query.release) params.set('release', query.release);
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
  const [release, setRelease] = useState<CatalogRelease | null>(null);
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
  /** ED-21b: keep a just-added key visible across the next catalog fetch. */
  const pinnedKey = useRef<CatalogKey | null>(null);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/catalog?${buildCatalogParams(projectId, query).toString()}`);
      const data = (await res.json().catch(() => ({}))) as ApiResponse;
      if (id !== requestId.current) return;
      if (!res.ok) {
        setRelease(null);
        setError(data.error || `HTTP ${res.status}`);
        return;
      }
      setProject(data.project);
      setRelease(data.release ?? null);
      setLanguages(data.languages || []);
      setNamespaceSummary(data.namespaceSummary || []);
      const incoming = flatten(data);
      const pin = pinnedKey.current;
      if (pin && !incoming.some((k) => k.id === pin.id)) {
        setKeys(insertKeySorted(incoming, pin));
      } else {
        pinnedKey.current = null;
        setKeys(incoming);
      }
      setPage(data.page ?? null);
    } catch (e) {
      if (id === requestId.current) setError(e instanceof Error ? e.message : String(e));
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
        const fetched = flatten(data);
        const seen = new Set(prev.map((k) => k.id));
        let incoming = [...prev, ...fetched.filter((k) => !seen.has(k.id))];
        const pin = pinnedKey.current;
        if (!pin) return incoming;
        const official = incoming.find((k) => k.id === pin.id);
        if (official) pinnedKey.current = null;
        incoming = incoming.filter((k) => k.id !== pin.id);
        return insertKeySorted(incoming, official ?? pin);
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

  /** ED-14/21b: a newly created key joins the loaded keys at its sorted position. */
  const addKey = useCallback((key: CatalogKey) => {
    setKeys((prev) => {
      const next = insertKeySorted(prev, key);
      if (next === prev) return prev;
      pinnedKey.current = key;
      setNamespaceSummary((sum) => bumpNamespaceSummary(sum, key.namespace));
      setPage((p) => (p ? { ...p, total: p.total + 1 } : p));
      return next;
    });
  }, []);

  /** Patch a key's metadata locally after a save. */
  const patchKey = useCallback((keyId: string, patch: KeyPatch) => {
    setKeys((prev) => prev.map((k) => (k.id === keyId ? { ...k, ...patch } : k)));
  }, []);

  return {
    project,
    release,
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
