'use client';

import { useEffect, useState, type KeyboardEvent } from 'react';
import type { CommentDto } from '@/lib/editor-v2/comments';
import { useEditorLocale, useEditorT } from './use-editor-t';

const isSubmit = (e: KeyboardEvent) => e.key === 'Enter' && (e.metaKey || e.ctrlKey);

/**
 * Comments tab of the right panel (ED-17): the thread of the focused key
 * (about the whole key or one language), resolve / reopen, edit your own
 * comment. Cmd/Ctrl+Enter posts.
 */
export function KeyCommentsPanel({
  keyId,
  lang,
  source,
  comments,
  error,
  onAdd,
  onEdit,
  onResolve,
  onDelete,
}: {
  keyId: string | null;
  lang: string | null;
  source: string;
  comments: CommentDto[] | null;
  error: boolean;
  onAdd: (body: string, languageCode: string | null) => Promise<boolean>;
  onEdit: (id: string, body: string) => Promise<boolean>;
  onResolve: (id: string, resolved: boolean) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const t = useEditorT();
  const locale = useEditorLocale();
  const [draft, setDraft] = useState('');
  const [scope, setScope] = useState<'key' | 'lang'>('key');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'save' | 'delete' | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  useEffect(() => {
    setEditing(null);
    setFailed(null);
  }, [keyId]);

  if (!keyId) return <p className="text-slate-500 dark:text-slate-400">{t('commentsPickKey')}</p>;
  const langScope = lang && lang !== source ? lang : null;

  async function post() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    const ok = await onAdd(body, scope === 'lang' && langScope ? langScope : null);
    setBusy(false);
    setFailed(ok ? null : 'save');
    if (ok) setDraft('');
  }
  async function saveEdit() {
    if (!editing?.body.trim()) return;
    const ok = await onEdit(editing.id, editing.body.trim());
    setFailed(ok ? null : 'save');
    if (ok) setEditing(null);
  }
  async function toggle(c: CommentDto) {
    setFailed((await onResolve(c.id, !c.resolvedAt)) ? null : 'save');
  }
  async function remove(c: CommentDto) {
    if (!window.confirm(t('commentsDeleteConfirm'))) return;
    const ok = await onDelete(c.id);
    setFailed(ok ? null : 'delete');
    if (ok) setEditing((e) => (e?.id === c.id ? null : e));
  }

  return (
    <div data-testid="key-comments" className="space-y-3 text-sm">
      {error && <p className="text-rose-700 dark:text-rose-300">{t('commentsError')}</p>}
      {comments && comments.length === 0 && (
        <p className="text-slate-500 dark:text-slate-400">{t('commentsEmpty')}</p>
      )}
      {comments && comments.length > 0 && (
        <ol className="space-y-2">
          {comments.map((c) => (
            <li
              key={c.id}
              data-testid="comment"
              data-resolved={c.resolvedAt ? 'true' : 'false'}
              className={`rounded border border-lx-line p-2 ${c.resolvedAt ? 'opacity-60' : ''}`}
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {c.author?.name || c.author?.email || t('historyNoAuthor')}
                </span>
                <span className="rounded bg-slate-100 px-1 dark:bg-lx-surface-subtle">
                  {c.languageCode ?? t('commentsWholeKey')}
                </span>
                <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString(locale)}</time>
                {c.editedAt && <span>{t('commentsEdited')}</span>}
                {c.resolvedAt && <span>{t('commentsResolvedLabel')}</span>}
              </div>
              {editing?.id === c.id ? (
                <div className="mt-1 space-y-1">
                  <textarea
                    data-testid="comment-edit-input"
                    aria-label={t('commentsEdit')}
                    value={editing.body}
                    autoFocus
                    rows={3}
                    onChange={(e) => setEditing({ id: c.id, body: e.target.value })}
                    onKeyDown={(e) => {
                      if (isSubmit(e)) {
                        e.preventDefault();
                        void saveEdit();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditing(null);
                      }
                    }}
                    className="w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    data-testid="comment-edit-save"
                    onClick={() => void saveEdit()}
                    className="rounded bg-lx-accent px-2 py-0.5 text-xs text-lx-accent-ink"
                  >
                    {t('commentsSave')}
                  </button>
                </div>
              ) : (
                <p className="mt-1 whitespace-pre-wrap break-words">{c.body}</p>
              )}
              <div className="mt-1 flex gap-3 text-[11px]">
                {c.mine && editing?.id !== c.id && (
                  <button
                    type="button"
                    data-testid="comment-edit"
                    onClick={() => setEditing({ id: c.id, body: c.body })}
                    className="text-lx-accent-text hover:underline"
                  >
                    {t('commentsEdit')}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="comment-resolve"
                  onClick={() => void toggle(c)}
                  className="text-lx-accent-text hover:underline"
                >
                  {c.resolvedAt ? t('commentsReopen') : t('commentsResolve')}
                </button>
                {c.canDelete && (
                  <button
                    type="button"
                    data-testid="comment-delete"
                    onClick={() => void remove(c)}
                    className="text-rose-700 dark:text-rose-300 hover:underline"
                  >
                    {t('commentsDelete')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      <form
        className="space-y-1"
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        <textarea
          data-testid="comment-input"
          aria-label={t('commentsNew')}
          placeholder={t('commentsPlaceholder')}
          value={draft}
          rows={3}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (isSubmit(e)) {
              e.preventDefault();
              void post();
            }
          }}
          className="w-full rounded border border-lx-line bg-white px-2 py-1 text-sm text-lx-ink placeholder:text-slate-400 dark:bg-lx-surface-subtle dark:placeholder:text-slate-500"
        />
        <div className="flex items-center gap-2">
          {langScope && (
            <select
              data-testid="comment-scope"
              aria-label={t('commentsScope')}
              value={scope}
              onChange={(e) => setScope(e.target.value as 'key' | 'lang')}
              className="rounded border border-lx-line bg-white px-1 py-0.5 text-xs text-lx-ink dark:bg-lx-surface-subtle"
            >
              <option value="key">{t('commentsWholeKey')}</option>
              <option value="lang">{t('commentsOnlyLang', { lang: langScope })}</option>
            </select>
          )}
          <button
            type="submit"
            data-testid="comment-post"
            disabled={busy || !draft.trim()}
            className="rounded bg-lx-accent px-2 py-1 text-xs text-lx-accent-ink disabled:opacity-50"
          >
            {t('commentsPost')}
          </button>
          <span role="status" className="text-xs text-rose-700 dark:text-rose-300">
            {failed === 'delete' ? t('commentsDeleteFailed') : failed ? t('commentsFailed') : ''}
          </span>
        </div>
      </form>
    </div>
  );
}
