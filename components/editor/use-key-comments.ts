'use client';

import { useCallback, useEffect, useState } from 'react';
import { COMMENT_POLL_MS, type CommentDto } from '@/lib/editor-v2/comments';

/**
 * ED-17: the comment thread of one key, loaded while the Comments tab is
 * open and polled so other users' comments appear without a reload.
 * `onChange` gets every fresh list (the shell updates the row counts).
 */
export function useKeyComments(
  projectId: string,
  keyId: string | null,
  enabled: boolean,
  onChange: (keyId: string, comments: CommentDto[]) => void,
) {
  const [data, setData] = useState<{ keyId: string; comments: CommentDto[] } | null>(null);
  const [error, setError] = useState(false);
  const want = enabled && keyId ? keyId : null;
  const url = `/api/projects/${projectId}/comments`;

  const accept = useCallback(
    (id: string, comments: CommentDto[]) => {
      setData({ keyId: id, comments });
      onChange(id, comments);
    },
    [onChange],
  );

  useEffect(() => {
    if (!want) return;
    let live = true;
    const load = () =>
      fetch(`${url}?keyId=${encodeURIComponent(want)}`)
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          const body = (await res.json()) as { comments: CommentDto[] };
          if (live) {
            setError(false);
            accept(want, body.comments);
          }
        })
        .catch(() => live && setError(true));
    void load();
    const timer = setInterval(() => void load(), COMMENT_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [url, want, accept]);

  const send = useCallback(
    async (method: 'POST' | 'PATCH', body: Record<string, unknown>): Promise<boolean> => {
      if (!want) return false;
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null);
      if (!res?.ok) return false;
      const { comment } = (await res.json()) as { comment: CommentDto };
      const cur = data?.keyId === want ? data.comments : [];
      const next = cur.some((c) => c.id === comment.id)
        ? cur.map((c) => (c.id === comment.id ? comment : c))
        : [...cur, comment];
      accept(want, next);
      return true;
    },
    [url, want, data, accept],
  );

  const remove = useCallback(
    async (commentId: string): Promise<boolean> => {
      if (!want) return false;
      const res = await fetch(`${url}?commentId=${encodeURIComponent(commentId)}`, {
        method: 'DELETE',
      }).catch(() => null);
      if (!res?.ok) return false;
      const cur = data?.keyId === want ? data.comments : [];
      accept(
        want,
        cur.filter((c) => c.id !== commentId),
      );
      return true;
    },
    [url, want, data, accept],
  );

  return {
    comments: data && data.keyId === keyId ? data.comments : null,
    error,
    add: (body: string, languageCode: string | null) =>
      send('POST', { keyId: want, body, languageCode }),
    edit: (commentId: string, body: string) => send('PATCH', { commentId, body }),
    resolve: (commentId: string, resolved: boolean) => send('PATCH', { commentId, resolved }),
    remove,
  };
}
