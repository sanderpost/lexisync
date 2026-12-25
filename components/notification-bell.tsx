'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { safeReturnTo } from '@/lib/safe-return-to';
import type { NotificationItem } from '@/lib/notifications';

type Phase = 'loading' | 'ready' | 'error';

const POLL_MS = 60_000;

/**
 * P2-07: the notification bell in the top bar. Shows the unread count, opens a list of the
 * latest notifications (text comes from the server in the user's language), marks them read.
 * Polls once a minute while the tab is visible.
 */
export function NotificationBell() {
  const { t, i18n } = useTranslation('auth');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as { items: NotificationItem[]; unread: number };
      setItems(d.items);
      setUnread(d.unread);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  async function post(body: Record<string, unknown>) {
    try {
      await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
    } catch {
      /* the next poll shows the real state */
    }
  }

  function markRead(item: NotificationItem) {
    if (item.readAt) return;
    setItems((list) =>
      list.map((i) => (i.id === item.id ? { ...i, readAt: new Date().toISOString() } : i)),
    );
    setUnread((n) => Math.max(0, n - 1));
    void post({ action: 'read', ids: [item.id] });
  }

  function markAllRead() {
    const now = new Date().toISOString();
    setItems((list) => list.map((i) => ({ ...i, readAt: i.readAt ?? now })));
    setUnread(0);
    void post({ action: 'read_all' });
  }

  function toggle() {
    setOpen((o) => {
      if (!o) void load();
      return !o;
    });
  }

  return (
    <div
      ref={root}
      className="relative"
      data-testid="notification-bell"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="notification-panel"
        aria-label={
          unread > 0
            ? t('notifications.ui.bellUnread', { count: unread })
            : t('notifications.ui.bell')
        }
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent dark:text-slate-200 dark:hover:bg-lx-surface-hover"
        data-testid="notification-bell-button"
      >
        <Bell size={18} aria-hidden="true" />
        {unread > 0 && (
          <span
            className="absolute -right-1 -top-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white"
            aria-hidden="true"
            data-testid="notification-count"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          id="notification-panel"
          role="region"
          aria-label={t('notifications.ui.title')}
          // BUG-05: on mobile span the viewport so the panel cannot run off the left edge;
          // anchored to the bell from sm up.
          className="fixed inset-x-3 top-16 z-50 rounded-lg border border-lx-line bg-white shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 dark:bg-lx-surface"
          data-testid="notification-panel"
        >
          <div className="flex items-center justify-between gap-2 border-b border-lx-line px-3 py-2">
            <h2 className="text-sm font-semibold text-lx-ink">{t('notifications.ui.title')}</h2>
            <button
              type="button"
              onClick={markAllRead}
              disabled={unread === 0}
              className="rounded text-xs font-medium text-lx-accent-text hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-lx-accent disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline"
              data-testid="notification-mark-all"
            >
              {t('notifications.ui.markAllRead')}
            </button>
          </div>
          <div className="max-h-96 overflow-y-auto">
            {phase === 'loading' && (
              <p className="px-3 py-4 text-sm text-lx-ink-muted" role="status">
                {t('notifications.ui.loading')}
              </p>
            )}
            {phase === 'error' && (
              <p className="px-3 py-4 text-sm text-rose-700 dark:text-rose-400" role="alert">
                {t('notifications.ui.loadFailed')}
              </p>
            )}
            {phase === 'ready' && items.length === 0 && (
              <p className="px-3 py-4 text-sm text-lx-ink-muted" data-testid="notification-empty">
                {t('notifications.ui.empty')}
              </p>
            )}
            {phase === 'ready' && items.length > 0 && (
              <ul
                className="divide-y divide-slate-100 dark:divide-lx-line"
                data-testid="notification-list"
              >
                {items.map((item) => {
                  const href = item.url ? safeReturnTo(item.url, '') : '';
                  const inner = (
                    <>
                      <span className="flex items-start gap-2">
                        {!item.readAt && (
                          <>
                            <span
                              aria-hidden="true"
                              className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-lx-accent"
                            />
                            <span className="sr-only">{t('notifications.ui.unread')}: </span>
                          </>
                        )}
                        <span className="min-w-0">
                          <span
                            className={
                              'block text-sm text-lx-ink ' +
                              (item.readAt ? 'font-normal' : 'font-semibold')
                            }
                          >
                            {item.title}
                          </span>
                          <span className="block text-xs text-slate-700 dark:text-slate-300">
                            {item.body}
                          </span>
                          <time
                            className="mt-0.5 block text-xs text-lx-ink-muted"
                            dateTime={item.createdAt}
                          >
                            {new Date(item.createdAt).toLocaleString(i18n?.language || 'en')}
                          </time>
                        </span>
                      </span>
                    </>
                  );
                  const cls =
                    'block w-full px-3 py-2 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lx-accent dark:hover:bg-lx-surface-hover';
                  return (
                    <li key={item.id} data-testid="notification-item">
                      {href ? (
                        <Link
                          href={href}
                          className={cls}
                          onClick={() => {
                            markRead(item);
                            setOpen(false);
                          }}
                        >
                          {inner}
                        </Link>
                      ) : (
                        <button type="button" className={cls} onClick={() => markRead(item)}>
                          {inner}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
