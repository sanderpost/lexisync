/**
 * Editor v2 pane layout (ED-1): widths and collapsed state of the filter
 * sidebar, the right panel and the key column. Persisted per user in
 * localStorage. Pure helpers only — the React hook lives in components/.
 */

export type PaneLayout = {
  sidebarWidth: number;
  panelWidth: number;
  keyColumnWidth: number;
  sidebarCollapsed: boolean;
  panelCollapsed: boolean;
};

export type WidthLimits = { min: number; max: number };

export const PANE_LIMITS = {
  sidebar: { min: 160, max: 480 },
  panel: { min: 240, max: 640 },
  keyColumn: { min: 144, max: 560 },
} as const satisfies Record<string, WidthLimits>;

export const DEFAULT_LAYOUT: PaneLayout = {
  sidebarWidth: 240,
  panelWidth: 360,
  keyColumnWidth: 280,
  sidebarCollapsed: false,
  panelCollapsed: false,
};

/** Keyboard resize step for a focused splitter (arrow keys). */
export const SPLITTER_STEP = 16;

export function clampWidth(value: number, limits: WidthLimits): number {
  if (!Number.isFinite(value)) return limits.min;
  return Math.min(limits.max, Math.max(limits.min, Math.round(value)));
}

export function layoutStorageKey(userId?: string | null): string {
  return `lexisync.editorV2.layout:${userId || 'anon'}`;
}

function num(raw: unknown, fallback: number, limits: WidthLimits): number {
  return typeof raw === 'number' ? clampWidth(raw, limits) : fallback;
}

/** Tolerant parse: unknown or broken input falls back to the defaults. */
export function parseLayout(raw: string | null | undefined): PaneLayout {
  if (!raw) return { ...DEFAULT_LAYOUT };
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_LAYOUT };
    data = parsed as Record<string, unknown>;
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
  return {
    sidebarWidth: num(data.sidebarWidth, DEFAULT_LAYOUT.sidebarWidth, PANE_LIMITS.sidebar),
    panelWidth: num(data.panelWidth, DEFAULT_LAYOUT.panelWidth, PANE_LIMITS.panel),
    keyColumnWidth: num(data.keyColumnWidth, DEFAULT_LAYOUT.keyColumnWidth, PANE_LIMITS.keyColumn),
    sidebarCollapsed: data.sidebarCollapsed === true,
    panelCollapsed: data.panelCollapsed === true,
  };
}

export function serializeLayout(layout: PaneLayout): string {
  return JSON.stringify(layout);
}

/**
 * Keyboard resize for a vertical splitter. `invert` is for a splitter on the
 * left edge of a right-hand pane (ArrowLeft makes that pane wider).
 * Returns null when the key is not a resize key.
 */
export function resizeByKey(
  current: number,
  key: string,
  limits: WidthLimits,
  opts: { invert?: boolean; step?: number } = {},
): number | null {
  const step = opts.step ?? SPLITTER_STEP;
  const sign = opts.invert ? -1 : 1;
  switch (key) {
    case 'ArrowRight':
      return clampWidth(current + sign * step, limits);
    case 'ArrowLeft':
      return clampWidth(current - sign * step, limits);
    case 'Home':
      return limits.min;
    case 'End':
      return limits.max;
    default:
      return null;
  }
}
