/**
 * Copy that is assembled from several keys (ED-28). Pure: takes the `t` of
 * the current language.
 */
import type { Suggestion } from '../assist';
import type { LiveFinding } from '../live-checks';
import type { ShortcutGroup, ShortcutId } from '../shortcuts';
import type { EditorT } from './index';

const ORIGINS = ['human', 'ai', 'memory', 'sync', 'import', 'restore', 'system'] as const;

/** "Label (Ctrl/Cmd+B)": a label with its shortcut hint. */
export function withChord(label: string, chord: string): string {
  return `${label} (${chord})`;
}

/** Label of a revision origin; unknown origins are shown as they are. */
export function originLabel(t: EditorT, origin: string): string {
  return (ORIGINS as readonly string[]).includes(origin)
    ? t(`origin.${origin as (typeof ORIGINS)[number]}`)
    : origin;
}

/** "3 updated, 1 skipped because of errors, 2 skipped." */
export function bulkResultText(
  t: EditorT,
  done: number,
  skipped: number,
  skippedErrors = 0,
): string {
  return (
    [
      t('bulkResult', { done }),
      skippedErrors ? t('bulkSkippedErrors', { count: skippedErrors }) : '',
      skipped ? t('bulkSkipped', { count: skipped }) : '',
    ]
      .filter(Boolean)
      .join(', ') + '.'
  );
}

/** "AI translate started for 5 translations (2 skipped: already translated)." */
export function jobStartedText(t: EditorT, n: number, skipped: number): string {
  const started = t('jobStarted', { count: n });
  if (!skipped) return started;
  // The skipped note sits inside the sentence, before its final full stop.
  return t('jobStartedSkipped', { started: started.replace(/\.$/, ''), count: skipped }) + '.';
}

/** The AI suggestion notice: with its Alt+n number when it has one. */
export function aiReadyText(t: EditorT, n: number | null): string {
  return n === null ? t('aiReady') : t('aiReadyNumbered', { n });
}

/** "Nothing left that needs attention…", with a hint when more can be loaded. */
export function noAttentionText(t: EditorT, lang: string, more: boolean): string {
  return more ? t('noAttentionMore', { lang }) : t('noAttention', { lang });
}

/** Conflict title for the author of the other version (or "someone else"). */
export function conflictTitleText(t: EditorT, author: string | null): string {
  return t('conflictTitle', { author: author ?? t('conflictSomeoneElse') });
}

/** Variant tab label: the base key or a gender context. */
export function variantName(t: EditorT, variant: string): string {
  return variant === ''
    ? t('variantLabel.base')
    : variant === 'male'
      ? t('variantLabel.male')
      : t('variantLabel.female');
}

export function variantTabText(t: EditorT, lang: string, variant: string): string {
  return t('variantTab', { lang, variant: variantName(t, variant) });
}

/** Publish button counts: "120 published · 3 drafts held back". */
export function publishCountsText(t: EditorT, published: number, drafts: number): string {
  return t('publishCounts', { published, count: drafts });
}

/** "Selection of 4 translations (2 keys)". */
export function selectionLongText(t: EditorT, pairs: number, keys: number): string {
  return t('selectionLong', { count: pairs, keys: t('keysCount', { count: keys }) });
}

/** A live-check finding as a sentence in the UI language. */
export function findingMessage(t: EditorT, f: Pick<LiveFinding, 'code' | 'params'>): string {
  const p = f.params ?? {};
  switch (f.code) {
    case 'placeholder_mismatch': {
      const parts = [
        p.missing?.length ? t('findings.placeholderMissing', { list: p.missing.join(', ') }) : '',
        p.extra?.length ? t('findings.placeholderExtra', { list: p.extra.join(', ') }) : '',
      ].filter(Boolean);
      return t('findings.placeholder_mismatch', { details: parts.join('; ') });
    }
    case 'line_breaks':
      return t('findings.line_breaks', { source: p.source ?? 0, value: p.value ?? 0 });
    case 'end_punctuation':
      return p.sourceEnd
        ? t('findings.end_punctuation', { punct: p.sourceEnd })
        : t('findings.end_punctuation_extra', { punct: String(p.value ?? '') });
    case 'icu_plural_categories':
      return t('findings.icu_plural_categories', {
        count: p.categories?.length ?? 0,
        lang: p.lang ?? '',
        list: (p.categories ?? []).join(', '),
      });
    case 'over_length':
      return t('findings.over_length', { count: p.over ?? 0, max: p.max ?? 0 });
    case 'glossary_required':
      return t('findings.glossary_required', {
        source: String(p.source ?? ''),
        target: p.target ?? '',
      });
    case 'glossary_forbidden':
      return p.target
        ? t('findings.glossary_forbidden_alt', { source: String(p.source ?? ''), target: p.target })
        : t('findings.glossary_forbidden', { source: String(p.source ?? '') });
    default:
      return t(`findings.${f.code}`);
  }
}

/** Title of an Assist suggestion: "TM 100%", "AI", "Same source: key", "Glossary: term". */
function mtProviderName(
  t: EditorT,
  provider: 'deepl' | 'google' | 'ai-gateway' | undefined,
): string | null {
  if (provider === 'deepl') return t('mtProvider.deepl');
  if (provider === 'google') return t('mtProvider.google');
  if (provider === 'ai-gateway') return t('mtProvider.openai');
  return null;
}

export function suggestionLabel(
  t: EditorT,
  s: Pick<Suggestion, 'kind' | 'score' | 'ref' | 'findings'> & { pick?: Suggestion['pick'] },
): string {
  switch (s.kind) {
    case 'tm':
      return t('suggestion.tm', { score: s.score });
    case 'ai': {
      const name = mtProviderName(t, s.pick?.kind === 'ai' ? s.pick.provider : undefined);
      const broken = s.findings?.some((f) => f.severity === 'error');
      if (name) {
        return broken
          ? t('suggestion.aiProviderError', { provider: name })
          : t('suggestion.aiProvider', { provider: name });
      }
      return broken ? t('suggestion.aiError') : t('suggestion.ai');
    }
    case 'duplicate':
      return t('suggestion.duplicate', { key: s.ref ?? '' });
    case 'glossary':
      return t('suggestion.glossary', { term: s.ref ?? '' });
  }
}

export function shortcutLabel(t: EditorT, id: ShortcutId): string {
  return t(`shortcuts.${id}`);
}

export function shortcutGroupLabel(t: EditorT, group: ShortcutGroup): string {
  return t(`shortcutGroups.${group}`);
}

/** How the Space key is named in the UI language (for `formatCombo`). */
export function spaceKeyName(t: EditorT): string {
  return t('shortcutKeyNames.space');
}
