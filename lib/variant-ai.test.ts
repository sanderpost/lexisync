import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMock: any = {
  project: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  organization: { findUniqueOrThrow: vi.fn() },
  variant: { findUnique: vi.fn() },
  key: { findMany: vi.fn() },
  translation: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  variantOverride: { findMany: vi.fn() },
  translateJob: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
  },
  translateJobItem: {
    createMany: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    groupBy: vi.fn(),
  },
};

const upsertVariantOverrideMock = vi.fn();
const writeTranslationValueMock = vi.fn();
const lookupTmMock = vi.fn();
const enqueueOutboxMock = vi.fn();
const notifyJobFinishedMock = vi.fn();
const getAiSettingsMock = vi.fn();
const providerTranslateMock = vi.fn();
const providerIsTransientMock = vi.fn();

vi.mock('@/lib/prisma', () => ({ default: prismaMock }));
vi.mock('@/lib/variants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/variants')>();
  return {
    ...actual,
    upsertVariantOverride: (...a: unknown[]) => upsertVariantOverrideMock(...a),
  };
});
vi.mock('@/lib/revisions', () => ({
  writeTranslationValue: (...a: unknown[]) => writeTranslationValueMock(...a),
}));
vi.mock('@/lib/i18n-intelligence/tm-store', () => ({
  lookupTm: (...a: unknown[]) => lookupTmMock(...a),
  bumpTmHitCount: vi.fn(),
  upsertTmFromApproved: vi.fn(),
}));
vi.mock('@/lib/outbox', () => ({
  enqueueOutbox: (...a: unknown[]) => enqueueOutboxMock(...a),
}));
vi.mock('@/lib/notification-events', () => ({
  notifyJobFinished: (...a: unknown[]) => notifyJobFinishedMock(...a),
}));
vi.mock('@/lib/ai-settings', () => ({
  getAiSettings: (...a: unknown[]) => getAiSettingsMock(...a),
}));
vi.mock('@/lib/i18n-intelligence/providers/registry', () => ({
  OPENAI_COMPATIBLE_PROVIDER_ID: 'ai-gateway',
  getProvider: () => ({
    id: 'ai-gateway',
    translate: (...a: unknown[]) => providerTranslateMock(...a),
    isTransientError: (...a: unknown[]) => providerIsTransientMock(...a),
  }),
}));

const {
  buildVariantItemContext,
  buildVariantRewriteSystemExtras,
  checkVariantTranslation,
  createVariantGenerateJob,
  filterVariantGlossaryForLang,
  findVariantCandidateKeys,
  matchSourceTermsInText,
  mergeVariantGlossaryTerms,
} = await import('./variant-ai');
const { processTranslateSegment } = await import('@/lib/i18n-intelligence/jobs');
const { VariantError } = await import('@/lib/variants');

beforeEach(() => {
  vi.clearAllMocks();
  getAiSettingsMock.mockResolvedValue({ enabled: true, model: 'gpt-test' });
  providerIsTransientMock.mockReturnValue(false);
  enqueueOutboxMock.mockResolvedValue(undefined);
  notifyJobFinishedMock.mockResolvedValue(undefined);
});

describe('matchSourceTermsInText & glossary helpers', () => {
  it('matches word-boundary and inflected/plural forms while respecting caseSensitive and enabled', () => {
    const terms = [
      {
        id: 't1',
        sourceTerm: 'Task',
        languageCode: null,
        targetTerm: 'Ticket',
        kind: 'required',
        caseSensitive: false,
        enabled: true,
      },
      {
        id: 't2',
        sourceTerm: 'Customer',
        languageCode: null,
        targetTerm: 'Client',
        kind: 'required',
        caseSensitive: false,
        enabled: true,
      },
      {
        id: 't3',
        sourceTerm: 'CRM',
        languageCode: null,
        targetTerm: 'Portal',
        kind: 'required',
        caseSensitive: true,
        enabled: true,
      },
      {
        id: 't4',
        sourceTerm: 'app',
        languageCode: null,
        targetTerm: 'tool',
        kind: 'preferred',
        caseSensitive: false,
        enabled: true,
      },
      {
        id: 't5',
        sourceTerm: 'DisabledTerm',
        languageCode: null,
        targetTerm: 'Other',
        kind: 'required',
        caseSensitive: false,
        enabled: false,
      },
    ];

    expect(matchSourceTermsInText('You have 3 open tasks for customers.', terms)).toEqual([
      'Task',
      'Customer',
    ]);
    expect(matchSourceTermsInText('Open the crm dashboard', terms)).toEqual([]);
    expect(matchSourceTermsInText('Open the CRM dashboard', terms)).toEqual(['CRM']);
    // Short word "app" must NOT match "application" or "appel"
    expect(matchSourceTermsInText('Open the application for DisabledTerm', terms)).toEqual([]);
  });

  it('merges parent and child glossary terms with child taking precedence', () => {
    const parent = [
      {
        id: 'p1',
        sourceTerm: 'Task',
        languageCode: 'nl',
        targetTerm: 'Ticket',
        kind: 'required',
        caseSensitive: false,
        enabled: true,
      },
      {
        id: 'p2',
        sourceTerm: 'Project',
        languageCode: null,
        targetTerm: 'Dossier',
        kind: 'preferred',
        caseSensitive: false,
        enabled: true,
      },
    ];
    const own = [
      {
        id: 'c1',
        sourceTerm: 'task',
        languageCode: 'nl',
        targetTerm: 'Melding',
        kind: 'required',
        caseSensitive: false,
        enabled: true,
      },
    ];

    const merged = mergeVariantGlossaryTerms(own, parent);
    const nl = filterVariantGlossaryForLang(merged, 'nl');
    expect(nl.map((t) => ({ id: t.id, targetTerm: t.targetTerm }))).toEqual([
      { id: 'c1', targetTerm: 'Melding' },
      { id: 'p2', targetTerm: 'Dossier' },
    ]);
    const de = filterVariantGlossaryForLang(merged, 'de');
    expect(de.map((t) => t.id)).toEqual(['p2']);
  });
});

describe('buildVariantRewriteSystemExtras & buildVariantItemContext', () => {
  it('includes grammatical rewrite rules, parent & child terminology instructions, and glossary', () => {
    const prompt = buildVariantRewriteSystemExtras({
      variantName: 'Acme Corp',
      variantSlug: 'acme',
      targetLang: 'nl',
      referenceLng: 'en',
      terminologyInstruction:
        'Gebruik "Melding" in plaats van "Taak" met passend lidwoord (de/het).',
      parentVariantName: 'Tickets',
      parentTerminologyInstruction: 'Use service-desk terminology throughout.',
      glossaryTerms: [
        {
          id: 'g1',
          sourceTerm: 'Task',
          languageCode: 'nl',
          targetTerm: 'Melding',
          kind: 'required',
          caseSensitive: false,
        },
      ],
    });

    expect(prompt).toContain('Rewrite the entire sentence naturally and grammatically in nl');
    expect(prompt).toContain('Do NOT perform naive find-and-replace');
    expect(prompt).toContain('Parent variant (Tickets) terminology instruction:');
    expect(prompt).toContain('Use service-desk terminology throughout.');
    expect(prompt).toContain('Variant (Acme Corp) terminology instruction:');
    expect(prompt).toContain('Gebruik "Melding"');
    expect(prompt).toContain('Task → Melding (required)');
  });

  it('attaches original source text in context only when targetLang differs from referenceLng', () => {
    const nlCtx = buildVariantItemContext({
      identifier: 'tasks.count',
      namespace: 'common',
      targetLang: 'nl',
      referenceLng: 'en',
      sourceValue: 'You have {{count}} open tasks',
    });
    expect(nlCtx).toContain('key: tasks.count');
    expect(nlCtx).toContain('original source (en): You have {{count}} open tasks');

    const enCtx = buildVariantItemContext({
      identifier: 'tasks.count',
      namespace: 'common',
      targetLang: 'en',
      referenceLng: 'en',
      sourceValue: 'You have {{count}} open tasks',
    });
    expect(enCtx).not.toContain('original source');
  });
});

describe('checkVariantTranslation', () => {
  it('accepts valid rewrite and inflected required glossary term, rejects broken placeholders/markup/glossary', () => {
    const terms = [
      {
        id: 'g1',
        sourceTerm: 'Task',
        languageCode: 'nl',
        targetTerm: 'Melding',
        kind: 'required' as const,
        caseSensitive: false,
      },
      {
        id: 'g2',
        sourceTerm: 'Taak',
        languageCode: 'nl',
        targetTerm: null,
        kind: 'forbidden' as const,
        caseSensitive: false,
      },
    ];

    expect(
      checkVariantTranslation({
        baseValue: 'Je hebt {{count}} open <strong>taken</strong>.',
        sourceLangText: 'You have {{count}} open Task.',
        resultText: 'Je hebt {{count}} open <strong>meldingen</strong>.',
        glossaryTerms: terms,
      }),
    ).toMatchObject({
      reason: null,
      glossaryInflection: [{ termId: 'g1', expected: 'Melding', found: 'meldingen' }],
    });

    expect(
      checkVariantTranslation({
        baseValue: 'Je hebt {{count}} open taken.',
        sourceLangText: 'You have {{count}} open Task.',
        resultText: 'Je hebt open meldingen.',
        glossaryTerms: terms,
      }).reason,
    ).toBe('placeholder_mismatch');

    expect(
      checkVariantTranslation({
        baseValue: 'Klik op <strong>taak</strong>.',
        sourceLangText: 'Click Task.',
        resultText: 'Klik op melding.',
        glossaryTerms: terms,
      }).reason,
    ).toBe('markup_mismatch');

    expect(
      checkVariantTranslation({
        baseValue: 'Open de taak.',
        sourceLangText: 'Open the Task.',
        resultText: 'Open de Taak.',
        glossaryTerms: terms,
      }).reason,
    ).toBe('glossary');
  });
});

describe('findVariantCandidateKeys', () => {
  const baseProject = {
    id: 'p1',
    referenceLng: 'en',
    languages: [{ code: 'en' }, { code: 'nl' }, { code: 'de' }],
  };
  const baseVariant = {
    id: 'v1',
    projectId: 'p1',
    slug: 'tickets',
    name: 'Tickets',
    archivedAt: null,
    terminologyInstruction: 'Use Ticket instead of Task',
    glossaryTerms: [
      {
        id: 'g1',
        sourceTerm: 'Task',
        languageCode: null,
        targetTerm: 'Ticket',
        kind: 'required',
        caseSensitive: false,
        enabled: true,
      },
    ],
    parent: null,
  };
  const projectKeys = [
    {
      id: 'k1',
      identifier: 'tasks.title',
      namespace: { name: 'common' },
      translations: [
        { languageCode: 'en', value: 'Open tasks', currentRevisionId: 'rev-en-1' },
        { languageCode: 'nl', value: 'Open taken', currentRevisionId: 'rev-nl-1' },
        { languageCode: 'de', value: 'Offene Aufgaben', currentRevisionId: 'rev-de-1' },
      ],
    },
    {
      id: 'k2',
      identifier: 'nav.settings',
      namespace: { name: 'common' },
      translations: [
        { languageCode: 'en', value: 'Settings', currentRevisionId: 'rev-en-2' },
        { languageCode: 'nl', value: 'Instellingen', currentRevisionId: 'rev-nl-2' },
      ],
    },
  ];

  it('discovers glossary-matching keys, skips non-stale overrides, and keeps stale overrides', async () => {
    prismaMock.project.findUnique.mockResolvedValue(baseProject);
    prismaMock.variant.findUnique.mockResolvedValue(baseVariant);
    prismaMock.translation.findMany.mockResolvedValue([]);
    prismaMock.key.findMany.mockResolvedValue(projectKeys);
    // Only non-stale overrides are returned by the where: { stale: false } query.
    prismaMock.variantOverride.findMany.mockResolvedValue([{ keyId: 'k1', languageCode: 'en' }]);

    const res = await findVariantCandidateKeys('p1', 'v1');
    expect(res.totalKeys).toBe(1);
    expect(res.totalPairs).toBe(2);
    expect(res.candidates.map((c) => `${c.keyId}:${c.languageCode}`)).toEqual(['k1:nl', 'k1:de']);
    expect(res.candidates[0]).toMatchObject({
      keyId: 'k1',
      languageCode: 'nl',
      baseValue: 'Open taken',
      baseRevisionId: 'rev-nl-1',
      sourceValue: 'Open tasks',
      matchedTerms: ['Task'],
    });
    expect(prismaMock.variantOverride.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ stale: false }),
      }),
    );
  });

  it('respects skipExisting: false and explicit keyIds', async () => {
    prismaMock.project.findUnique.mockResolvedValue(baseProject);
    prismaMock.variant.findUnique.mockResolvedValue(baseVariant);
    prismaMock.translation.findMany.mockResolvedValue([]);
    prismaMock.key.findMany.mockResolvedValue([projectKeys[1]]);

    const res = await findVariantCandidateKeys('p1', 'v1', {
      keyIds: ['k2'],
      languages: ['nl'],
      skipExisting: false,
    });
    expect(prismaMock.variantOverride.findMany).not.toHaveBeenCalled();
    expect(res.totalKeys).toBe(1);
    expect(res.totalPairs).toBe(1);
    expect(res.candidates[0]).toMatchObject({
      keyId: 'k2',
      languageCode: 'nl',
      baseValue: 'Instellingen',
    });
  });

  it('rejects archived variants with 409', async () => {
    prismaMock.project.findUnique.mockResolvedValue(baseProject);
    prismaMock.variant.findUnique.mockResolvedValue({
      ...baseVariant,
      archivedAt: new Date('2026-12-20T00:00:00Z'),
    });

    await expect(findVariantCandidateKeys('p1', 'v1')).rejects.toMatchObject({
      code: 'variant_archived',
      status: 409,
    });
  });

  it('rejects unknown explicit keyIds with 404', async () => {
    prismaMock.project.findUnique.mockResolvedValue(baseProject);
    prismaMock.variant.findUnique.mockResolvedValue(baseVariant);
    prismaMock.translation.findMany.mockResolvedValue([]);
    prismaMock.key.findMany.mockResolvedValue([]);

    await expect(
      findVariantCandidateKeys('p1', 'v1', { keyIds: ['missing'] }),
    ).rejects.toBeInstanceOf(VariantError);
  });
});

describe('processTranslateSegment for variant_generate (job.variantId != null)', () => {
  const jobRecord = {
    id: 'job-1',
    projectId: 'p1',
    organizationId: 'org-1',
    variantId: 'v-child',
    type: 'variant_generate',
    status: 'queued',
    policySnapshot: {},
    project: {
      referenceLng: 'en',
      styleGuide: null,
      autoTranslateConfig: null,
    },
  };

  const childVariant = {
    id: 'v-child',
    projectId: 'p1',
    slug: 'acme',
    name: 'Acme Corp',
    archivedAt: null,
    terminologyInstruction: 'Use "Melding" in Dutch.',
    glossaryTerms: [
      {
        id: 'g-nl',
        sourceTerm: 'Task',
        languageCode: 'nl',
        targetTerm: 'Melding',
        kind: 'required',
        caseSensitive: false,
        enabled: true,
      },
    ],
    parent: {
      id: 'v-parent',
      name: 'Tickets',
      archivedAt: null,
      terminologyInstruction: 'Use service-desk language.',
      glossaryTerms: [],
    },
  };

  it('writes draft VariantOverride with origin=ai without touching Base translations, and quarantines validation failures', async () => {
    prismaMock.translateJob.findUnique.mockResolvedValue(jobRecord);
    prismaMock.organization.findUniqueOrThrow.mockResolvedValue({ aiConcurrency: 2 });
    prismaMock.translateJob.count.mockResolvedValue(0);
    prismaMock.translateJob.update.mockResolvedValue({});
    prismaMock.variant.findUnique.mockResolvedValue(childVariant);

    prismaMock.translateJobItem.findMany.mockResolvedValue([
      {
        id: 'item-ok',
        keyId: 'k1',
        languageCode: 'nl',
        sourceText: 'Je hebt {{count}} open taak.',
        sourceRevisionId: 'rev-nl-1',
        attempts: 0,
      },
      {
        id: 'item-bad',
        keyId: 'k2',
        languageCode: 'nl',
        sourceText: 'Bekijk taak {{id}}.',
        sourceRevisionId: 'rev-nl-2',
        attempts: 0,
      },
    ]);
    prismaMock.key.findMany.mockResolvedValue([
      {
        id: 'k1',
        identifier: 'tasks.one',
        description: null,
        maxLength: null,
        namespace: { name: 'common' },
      },
      {
        id: 'k2',
        identifier: 'tasks.view',
        description: null,
        maxLength: null,
        namespace: { name: 'common' },
      },
    ]);
    prismaMock.translation.findMany.mockResolvedValue([
      { keyId: 'k1', value: 'You have {{count}} open Task.' },
      { keyId: 'k2', value: 'View Task {{id}}.' },
    ]);

    providerTranslateMock.mockResolvedValue({
      provider: 'ai-gateway',
      model: 'gpt-test',
      items: [
        { id: 'item-ok', text: 'Je hebt {{count}} open melding.', confidence: 'high' },
        // Dropped placeholder {{id}} → must be quarantined, NOT written!
        { id: 'item-bad', text: 'Bekijk melding.', confidence: 'medium' },
      ],
    });

    upsertVariantOverrideMock.mockResolvedValue({
      override: { id: 'ov-1', contentStatus: 'draft', origin: 'ai' },
      revision: { id: 'ov-rev-1' },
    });
    prismaMock.translateJobItem.update.mockResolvedValue({});
    prismaMock.translateJobItem.groupBy.mockResolvedValue([
      { status: 'written', _count: { _all: 1 } },
      { status: 'quarantined', _count: { _all: 1 } },
    ]);

    const res = await processTranslateSegment({ jobId: 'job-1', offset: 0, limit: 50 });

    expect(res.jobStatus).toBe('partial');
    expect(res.quarantined).toBe(1);
    // Base TM and Base translation writes MUST NOT be touched.
    expect(lookupTmMock).not.toHaveBeenCalled();
    expect(writeTranslationValueMock).not.toHaveBeenCalled();
    expect(prismaMock.translation.upsert).not.toHaveBeenCalled();
    expect(prismaMock.translation.update).not.toHaveBeenCalled();

    // Provider received parent + child terminology instructions and Base target text.
    const providerCall = providerTranslateMock.mock.calls[0][0];
    expect(providerCall.systemExtras).toContain(
      'Parent variant (Tickets) terminology instruction:',
    );
    expect(providerCall.systemExtras).toContain('Variant (Acme Corp) terminology instruction:');
    expect(providerCall.systemExtras).toContain('Task → Melding (required)');
    expect(providerCall.items[0].source).toBe('Je hebt {{count}} open taak.');
    expect(providerCall.items[0].context).toContain(
      'original source (en): You have {{count}} open Task.',
    );

    // Passing item wrote a draft AI VariantOverride.
    expect(upsertVariantOverrideMock).toHaveBeenCalledTimes(1);
    expect(upsertVariantOverrideMock).toHaveBeenCalledWith('p1', 'acme', {
      keyId: 'k1',
      languageCode: 'nl',
      value: 'Je hebt {{count}} open melding.',
      contentStatus: 'draft',
      reviewStatus: 'unreviewed',
      origin: 'ai',
    });

    // Failing item was quarantined with placeholder_mismatch.
    expect(prismaMock.translateJobItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'item-bad' },
        data: expect.objectContaining({
          status: 'quarantined',
          quarantineReason: 'placeholder_mismatch',
        }),
      }),
    );
  });

  it('createVariantGenerateJob creates TranslateJob with variantId and items', async () => {
    prismaMock.translateJob.findUnique.mockResolvedValue(null);
    prismaMock.project.findUnique.mockResolvedValue({
      id: 'p1',
      organizationId: 'org-1',
      referenceLng: 'en',
      languages: [{ code: 'nl' }],
      autoTranslateConfig: null,
    });
    prismaMock.variant.findUnique
      .mockResolvedValueOnce({ id: 'v1', archivedAt: null })
      .mockResolvedValueOnce({
        id: 'v1',
        projectId: 'p1',
        slug: 'tickets',
        name: 'Tickets',
        archivedAt: null,
        terminologyInstruction: null,
        glossaryTerms: [
          {
            id: 'g1',
            sourceTerm: 'Task',
            languageCode: null,
            targetTerm: 'Ticket',
            kind: 'required',
            caseSensitive: false,
            enabled: true,
          },
        ],
        parent: null,
      });
    prismaMock.translation.findMany.mockResolvedValue([]);
    prismaMock.key.findMany.mockResolvedValue([]);
    prismaMock.variantOverride.findMany.mockResolvedValue([]);
    prismaMock.translateJob.create.mockResolvedValue({
      id: 'job-empty',
      status: 'completed',
    });

    const out = await createVariantGenerateJob({
      organizationId: 'org-1',
      projectId: 'p1',
      slug: 'tickets',
      idempotencyKey: 'idem-1',
    });

    expect(out).toMatchObject({
      jobId: 'job-empty',
      status: 'completed',
      itemCount: 0,
      variantId: 'v1',
      variantSlug: 'tickets',
      reused: false,
    });
    expect(prismaMock.translateJob.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          variantId: 'v1',
          type: 'variant_generate',
        }),
      }),
    );
  });
});
