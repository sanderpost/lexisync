/**
 * ED-6 filter state in the URL (status, flags, flang), next to the view
 * settings params. Pure helpers so reload restores the same server query.
 */
import {
  parseEditorStatus,
  parseFlags,
  type EditorFilterStatus,
  type EditorFlag,
} from './status-filter';

export type EditorFilters = {
  status: EditorFilterStatus | null;
  flags: EditorFlag[];
  /** Language the status/flags apply to; '' = the first visible target. */
  lang: string;
};

export const EMPTY_FILTERS: EditorFilters = { status: null, flags: [], lang: '' };

export function readFilters(search: string): EditorFilters {
  const p = new URLSearchParams(search);
  return {
    status: parseEditorStatus(p.get('status')),
    // UX-03: deep links may use the singular `flag` alias.
    flags: parseFlags(p.get('flags') ?? p.get('flag')),
    lang: (p.get('flang') || p.get('lang') || '').trim(),
  };
}

/** The search string with the filter params replaced (others kept). */
export function writeFilters(search: string, f: EditorFilters): string {
  const p = new URLSearchParams(search);
  p.delete('status');
  p.delete('flags');
  p.delete('flag');
  p.delete('flang');
  if (f.status) p.set('status', f.status);
  if (f.flags.length) p.set('flags', f.flags.join(','));
  if (f.lang && (f.status || f.flags.length)) p.set('flang', f.lang);
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function toggleFlag(flags: EditorFlag[], flag: EditorFlag): EditorFlag[] {
  return flags.includes(flag) ? flags.filter((f) => f !== flag) : [...flags, flag];
}

export function hasFilters(f: EditorFilters): boolean {
  return !!f.status || f.flags.length > 0;
}

/** Whole percentage, never 100 unless complete. */
export function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.floor((part / total) * 100);
}
