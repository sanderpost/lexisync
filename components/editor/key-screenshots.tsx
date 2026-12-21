'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  SCREENSHOT_MAX_BYTES,
  SCREENSHOT_TYPES,
  rectFromDrag,
  type Rect,
  type ScreenshotDto,
} from '@/lib/editor-v2/screenshots';
import { useEditorT } from './use-editor-t';

type Msg = '' | 'tooLarge' | 'wrongType' | 'failed';
const MSG_KEY = {
  tooLarge: 'shotsTooLarge',
  wrongType: 'shotsWrongType',
  failed: 'shotsFailed',
} as const;

/** ED-18: screenshots of one key (list, upload, link existing, highlight, unlink). */
export function useKeyScreenshots(projectId: string, keyId: string) {
  const url = `/api/projects/${projectId}/screenshots`;
  const [data, setData] = useState<{ keyId: string; list: ScreenshotDto[] } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    setError(false);
    fetch(`${url}?keyId=${encodeURIComponent(keyId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { screenshots?: ScreenshotDto[] };
        if (!Array.isArray(body.screenshots)) throw new Error('bad response');
        if (live) setData({ keyId, list: body.screenshots });
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [url, keyId]);

  const list = data?.keyId === keyId ? data.list : null;
  const put = useCallback(
    (shot: ScreenshotDto) =>
      setData((d) => {
        const cur = d?.keyId === keyId ? d.list : [];
        return {
          keyId,
          list: cur.some((s) => s.id === shot.id)
            ? cur.map((s) => (s.id === shot.id ? shot : s))
            : [...cur, shot],
        };
      }),
    [keyId],
  );

  async function upload(file: File): Promise<Msg> {
    if (file.size > SCREENSHOT_MAX_BYTES) return 'tooLarge';
    if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) return 'wrongType';
    const fd = new FormData();
    fd.append('file', file);
    fd.append('keyId', keyId);
    const res = await fetch(url, { method: 'POST', body: fd }).catch(() => null);
    if (res?.status === 413) return 'tooLarge';
    if (res?.status === 415) return 'wrongType';
    if (!res?.ok) return 'failed';
    put(((await res.json()) as { screenshot: ScreenshotDto }).screenshot);
    return '';
  }

  async function link(screenshotId: string, rect?: Rect | null): Promise<boolean> {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screenshotId, keyId, ...(rect !== undefined ? { rect } : {}) }),
    }).catch(() => null);
    if (!res?.ok) return false;
    put(((await res.json()) as { screenshot: ScreenshotDto }).screenshot);
    return true;
  }

  async function unlink(screenshotId: string): Promise<boolean> {
    const q = `keyId=${encodeURIComponent(keyId)}&screenshotId=${encodeURIComponent(screenshotId)}`;
    const res = await fetch(`${url}?${q}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) return false;
    setData((d) => d && { ...d, list: d.list.filter((s) => s.id !== screenshotId) });
    return true;
  }

  async function projectList(): Promise<ScreenshotDto[] | null> {
    const res = await fetch(`${url}?all=1`).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json()) as { screenshots?: ScreenshotDto[] };
    return Array.isArray(body.screenshots) ? body.screenshots : null;
  }

  return { list, error, upload, link, unlink, projectList };
}

function Highlight({ rect }: { rect: Rect | null | undefined }) {
  if (!rect) return null;
  return (
    <span
      data-testid="shot-rect"
      className="pointer-events-none absolute rounded-sm border-2 border-rose-500 bg-rose-500/10"
      style={{
        left: `${rect.x * 100}%`,
        top: `${rect.y * 100}%`,
        width: `${rect.w * 100}%`,
        height: `${rect.h * 100}%`,
      }}
    />
  );
}

/** Enlarged view: drag to draw the highlight for this key. */
function ShotView({
  shot,
  onClose,
  onRect,
  onUnlink,
}: {
  shot: ScreenshotDto;
  onClose: () => void;
  onRect: (rect: Rect | null) => void;
  onUnlink: () => void;
}) {
  const t = useEditorT();
  const box = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const point = (e: MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: r.width ? (e.clientX - r.left) / r.width : 0,
      y: r.height ? (e.clientY - r.top) / r.height : 0,
    };
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('shots')}
      data-testid="shot-view"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-slate-900/80 dark:bg-slate-950/85 p-6"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex w-full max-w-5xl items-center gap-2 text-xs text-white">
        <span className="flex-1">{t('shotsDrawHint')}</span>
        {shot.rect && (
          <button
            type="button"
            data-testid="shot-clear"
            onClick={() => onRect(null)}
            className="rounded bg-white/10 dark:bg-lx-surface/10 px-2 py-1 hover:bg-white/20"
          >
            {t('shotsClearRect')}
          </button>
        )}
        <button
          type="button"
          data-testid="shot-unlink"
          onClick={onUnlink}
          className="rounded bg-white/10 dark:bg-lx-surface/10 px-2 py-1 hover:bg-white/20"
        >
          {t('shotsUnlink')}
        </button>
        <button
          type="button"
          data-testid="shot-close"
          autoFocus
          onClick={onClose}
          className="rounded bg-white dark:bg-lx-surface px-2 py-1 text-slate-900 dark:text-lx-ink"
        >
          {t('shotsClose')}
        </button>
      </div>
      <div
        ref={box}
        data-testid="shot-canvas"
        className="relative max-h-[85vh] max-w-5xl cursor-crosshair select-none"
        onMouseDown={(e) => {
          setStart(point(e));
          setDraft(null);
        }}
        onMouseMove={(e) => start && setDraft(rectFromDrag(start, point(e)))}
        onMouseUp={(e) => {
          if (!start) return;
          const rect = rectFromDrag(start, point(e));
          setStart(null);
          setDraft(null);
          if (rect) onRect(rect);
        }}
      >
        <img src={shot.url} alt="" draggable={false} className="max-h-[85vh] max-w-full" />
        <Highlight rect={draft ?? shot.rect} />
      </div>
    </div>
  );
}

/**
 * Screenshots section of the Context tab (ED-18): thumbnails with the key's
 * highlight, click to enlarge (and draw the highlight), paste / drop / pick a
 * file to upload, or link a screenshot already in the project.
 */
export function KeyScreenshots({ projectId, keyId }: { projectId: string; keyId: string }) {
  const t = useEditorT();
  const shots = useKeyScreenshots(projectId, keyId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>('');
  const [open, setOpen] = useState<string | null>(null);
  const [picker, setPicker] = useState<ScreenshotDto[] | null>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    setOpen(null);
    setPicker(null);
    setMsg('');
  }, [keyId]);

  async function take(files: FileList | File[] | null | undefined) {
    const file = files?.[0];
    if (!file || busy) return;
    setBusy(true);
    setMsg(await shots.upload(file));
    setBusy(false);
  }
  const done = (ok: boolean) => setMsg(ok ? '' : 'failed');
  const linked = new Set((shots.list ?? []).map((s) => s.id));
  const viewing = shots.list?.find((s) => s.id === open) ?? null;

  return (
    <section
      data-testid="key-screenshots"
      data-drop={over || undefined}
      tabIndex={0}
      aria-label={t('shots')}
      onPaste={(e) => {
        const files = [...e.clipboardData.files];
        if (files.length) {
          e.preventDefault();
          void take(files);
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void take(e.dataTransfer.files);
      }}
      className={`rounded border border-dashed p-2 outline-none focus:ring-1 focus:ring-lx-accent ${over ? 'border-lx-accent bg-indigo-50 dark:bg-indigo-950/40' : 'border-lx-line'}`}
    >
      <h3 className="text-xs text-slate-500 dark:text-slate-400" title={t('shotsHint')}>
        {t('shots')}
      </h3>
      {shots.error ? (
        <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">{t('shotsError')}</p>
      ) : shots.list === null ? (
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">…</p>
      ) : shots.list.length === 0 ? (
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('shotsEmpty')}</p>
      ) : (
        <ul className="mt-1 grid grid-cols-2 gap-2">
          {shots.list.map((s) => (
            <li key={s.id} className="space-y-1">
              <button
                type="button"
                data-testid="shot-thumb"
                data-id={s.id}
                title={`${t('shotsOpen')} (${s.width}×${s.height})`}
                onClick={() => setOpen(s.id)}
                className="relative block w-full overflow-hidden rounded border border-lx-line bg-slate-50 dark:bg-lx-surface-subtle"
              >
                <img src={s.url} alt="" loading="lazy" className="block w-full" />
                <Highlight rect={s.rect} />
              </button>
              <button
                type="button"
                data-testid="shot-unlink"
                data-id={s.id}
                onClick={() => void shots.unlink(s.id).then((ok) => done(ok))}
                className="w-full rounded border border-lx-line px-2 py-0.5 text-xs text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/50"
              >
                {t('shotsUnlink')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{t('shotsHint')}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        <input
          ref={fileRef}
          type="file"
          data-testid="shot-file"
          aria-label={t('shotsUpload')}
          accept={SCREENSHOT_TYPES.join(',')}
          className="hidden"
          onChange={(e) => {
            void take(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          data-testid="shot-upload"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="rounded border border-lx-line px-2 py-0.5 hover:bg-slate-50 dark:hover:bg-lx-surface-hover disabled:opacity-50"
        >
          {busy ? t('shotsUploading') : t('shotsUpload')}
        </button>
        <button
          type="button"
          data-testid="shot-link"
          onClick={async () => {
            const all = await shots.projectList();
            if (!all) return done(false);
            setPicker(all.filter((s) => !linked.has(s.id)));
          }}
          className="rounded border border-lx-line px-2 py-0.5 hover:bg-slate-50 dark:hover:bg-lx-surface-hover"
        >
          {t('shotsLink')}
        </button>
        {msg && (
          <span role="alert" className="text-rose-700 dark:text-rose-300">
            {t(MSG_KEY[msg])}
          </span>
        )}
      </div>
      {picker && (
        <div data-testid="shot-picker" className="mt-2 rounded border border-lx-line p-2">
          <p className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t('shotsLinkTitle')}
          </p>
          {picker.length === 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">{t('shotsLinkNone')}</p>
          ) : (
            <ul className="grid grid-cols-3 gap-1">
              {picker.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    data-testid="shot-pick"
                    data-id={s.id}
                    title={t('keysCount', { count: s.keyCount ?? 0 })}
                    onClick={async () => {
                      const ok = await shots.link(s.id);
                      done(ok);
                      if (ok) setPicker(null);
                    }}
                    className="block w-full overflow-hidden rounded border border-lx-line hover:ring-1 hover:ring-lx-accent"
                  >
                    <img src={s.url} alt="" loading="lazy" className="block w-full" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {viewing && (
        <ShotView
          shot={viewing}
          onClose={() => setOpen(null)}
          onRect={async (rect) => done(await shots.link(viewing.id, rect))}
          onUnlink={async () => {
            const ok = await shots.unlink(viewing.id);
            done(ok);
            if (ok) setOpen(null);
          }}
        />
      )}
    </section>
  );
}
