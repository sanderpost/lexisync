/**
 * Project quality + review policy (stored on Project.qualityConfig JSON).
 *
 * Example:
 * {
 *   "blockPublishOn": ["placeholder_mismatch", "invalid_message_syntax", "missing_plural_form", "empty_value"],
 *   "review": {
 *     "mode": "ai_only" | "off" | "selected" | "production" | "all",
 *     "languages": ["nl", "de"],
 *     "aiGenerated": "required" | "optional" | "off",
 *     "humanEdited": "optional" | "required" | "off",
 *     "production": "required" | "optional" | "off"
 *   }
 * }
 */

export type IssueCode =
  | 'empty_value'
  | 'stale_target'
  | 'placeholder_mismatch'
  | 'invalid_message_syntax'
  | 'missing_plural_form'
  | 'markup_mismatch'
  | 'unapproved_revision'
  | 'glossary_inflection'
  | 'system_validation';

export type ReviewRequirement = 'off' | 'optional' | 'required';

export type ReviewMode = 'off' | 'ai_only' | 'selected' | 'production' | 'all';

export type QualityConfig = {
  blockPublishOn?: IssueCode[];
  review?: {
    mode?: ReviewMode;
    /** Used when mode === 'selected' */
    languages?: string[];
    aiGenerated?: ReviewRequirement;
    humanEdited?: ReviewRequirement;
    /** Gate production publishes when mode is production/all */
    production?: ReviewRequirement;
  };
};

export const DEFAULT_BLOCK_PUBLISH_ON: IssueCode[] = [
  'placeholder_mismatch',
  'invalid_message_syntax',
  'missing_plural_form',
  'empty_value',
];

export const DEFAULT_QUALITY_CONFIG: QualityConfig = {
  blockPublishOn: [...DEFAULT_BLOCK_PUBLISH_ON],
  review: {
    // Default off so existing projects keep publishing; enable via qualityConfig.
    mode: 'off',
    aiGenerated: 'required',
    humanEdited: 'optional',
    production: 'required',
    languages: [],
  },
};

export function parseQualityConfig(raw: unknown): QualityConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_QUALITY_CONFIG };
  const o = raw as QualityConfig;
  return {
    blockPublishOn: Array.isArray(o.blockPublishOn)
      ? (o.blockPublishOn as IssueCode[])
      : [...DEFAULT_BLOCK_PUBLISH_ON],
    review: {
      mode: o.review?.mode || DEFAULT_QUALITY_CONFIG.review!.mode,
      languages: o.review?.languages || [],
      aiGenerated: o.review?.aiGenerated || 'required',
      humanEdited: o.review?.humanEdited || 'optional',
      production: o.review?.production || 'required',
    },
  };
}

/** Does review policy require approval for this translation row? */
export function reviewRequiredFor(opts: {
  config: QualityConfig;
  languageCode: string;
  origin: string;
  publishVersion?: string;
}): boolean {
  const mode = opts.config.review?.mode || 'off';
  if (mode === 'off') return false;

  if (mode === 'ai_only') {
    if (opts.origin !== 'ai') return false;
    return (opts.config.review?.aiGenerated || 'required') === 'required';
  }

  if (mode === 'selected') {
    const langs = opts.config.review?.languages || [];
    if (!langs.includes(opts.languageCode)) return false;
  }

  if (mode === 'production') {
    if (opts.publishVersion && opts.publishVersion !== 'production') return false;
    return (opts.config.review?.production || 'required') === 'required';
  }

  // mode === 'all' or selected (matched)
  if (opts.origin === 'ai') {
    return (opts.config.review?.aiGenerated || 'required') === 'required';
  }
  return (opts.config.review?.humanEdited || 'optional') === 'required';
}
