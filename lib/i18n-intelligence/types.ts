/**
 * Phase 3 — Automated language intelligence shared types.
 *
 * Kept dependency-free so they can be imported from server, client, and the
 * pure libs without pulling Prisma along.
 */

export type ProviderId = 'ai-gateway' | 'tm' | 'human' | string;

export type Confidence = 'high' | 'medium' | 'low';

export type MemoryMatch = 'exact' | 'normalized' | null;

/** Translator memory: provenance for generated values (Phase 3 plan). */
export type Provenance = {
  jobId?: string;
  jobItemId?: string;
  provider?: ProviderId;
  model?: string;
  sourceRevisionId?: string;
  memoryEntryId?: string;
  memoryMatch?: MemoryMatch;
  confidence?: Confidence;
  glossaryTermIds?: string[];
  styleGuideHash?: string;
};

/** Style guide (stored on Project.styleGuide JSON). */
export type StyleGuide = {
  tone: string;
  formality: string;
  capitalization: string;
  uiRules: string[];
  customNotes: string;
};

/** Auto-translate policy (stored on Project.autoTranslateConfig JSON). */
export type OnSourceWrite = 'off' | 'enqueue' | 'enqueue_if_pro';
export type WriteMode = 'fill' | 'refresh_stale' | 'suggest';
export type AutoTargetLanguages = 'all' | string[];

export type AutoTranslateConfig = {
  enabled: boolean;
  onSourceWrite: OnSourceWrite;
  modes: {
    fillMissing: boolean;
    refreshStale: boolean;
    suggestOnly: boolean;
  };
  targetLanguages: AutoTargetLanguages;
  provider: ProviderId;
  fallbackProviders: ProviderId[];
  /**
   * Providers to try, first to last. Empty means
   * `[provider, ...fallbackProviders]`. Unknown ids are ignored at run time.
   */
  providerOrder: ProviderId[];
  preferTranslationMemory: boolean;
  tm: {
    exact: boolean;
    normalized: boolean;
  };
  writeMode: WriteMode;
  review: 'follow_project' | 'required' | 'optional';
  maxKeysPerJob: number;
  maxProviderCallsPerJob: number;
};

/** Glossary term kinds (kept as string union to match String column style). */
export type GlossaryKind = 'required' | 'preferred' | 'forbidden';

export type GlossaryTerm = {
  id: string;
  sourceTerm: string;
  /** null = applies to every target language */
  languageCode?: string | null;
  /** null for forbidden terms */
  targetTerm?: string | null;
  kind: GlossaryKind;
  caseSensitive?: boolean;
  notes?: string | null;
  enabled?: boolean;
};

/** TranslateJob + TranslateJobItem statuses (String column values). */
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'partial';

export type JobTrigger = 'source_write' | 'sync' | 'api' | 'dashboard' | 'schedule';
export type JobType =
  'auto' | 'bulk' | 'refresh_stale' | 'fill_missing' | 'suggest' | 'variant_generate';

export type JobItemStatus =
  | 'pending'
  | 'tm_hit'
  | 'provider_pending'
  | 'provider_done'
  | 'validated'
  | 'written'
  | 'failed'
  | 'quarantined'
  | 'skipped';
