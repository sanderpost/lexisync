import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accessForKey, forbidden } from '@/lib/access';
import { requireOrgFromApiKey } from '@/lib/auth';
import { syncEntriesFromFile } from '@/lib/formats/exchange';
import { applySyncBatch, applySyncKeyMeta, flattenLocaleJson, parseSyncKeyMeta } from '@/lib/sync';
import { utf8Bytes } from '@/lib/limits';
import {
  assertOpenRelease,
  attachKeysToReleaseAndNewerOpen,
  optionalReleaseName,
} from '@/lib/source-releases';
import { legacyReleaseErrorResponse, releaseFromRequest } from '@/lib/source-releases-http';

export async function POST(req: Request) {
  try {
    const org = await requireOrgFromApiKey(req);
    if (!org) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const projectId = body.projectId as string;
    const languageCode = (body.languageCode as string) || 'en';
    const format = typeof body.format === 'string' ? body.format : '';
    const payload = body.data as Record<string, unknown>;

    if (!projectId || (format ? typeof body.raw !== 'string' : !payload)) {
      return NextResponse.json(
        { error: format ? 'projectId and raw required' : 'projectId and data required' },
        { status: 400 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const { hasScope } = await import('@/lib/auth');
    const isSource = languageCode === (project.referenceLng || 'en');
    if (isSource && !hasScope(org, 'source:write')) {
      return NextResponse.json({ error: 'Missing scope: source:write' }, { status: 403 });
    }
    if (!isSource && !hasScope(org, 'translation:write')) {
      return NextResponse.json({ error: 'Missing scope: translation:write' }, { status: 403 });
    }

    // P2-02: sync makes keys and writes source text or translations of the member behind the key.
    const access = accessForKey(org);
    if (!access.can('keys.write') || (!isSource && !access.can('translate', languageCode))) {
      return forbidden();
    }

    // Optional key metadata (Editor v2 ED-7):
    //   keyMeta: { "<namespace>": { "<identifier>": { description?, maxLength?, tags? } } }
    const keyMeta = parseSyncKeyMeta(body.keyMeta);
    if ('error' in keyMeta) {
      return NextResponse.json({ error: keyMeta.error }, { status: 400 });
    }

    // SR-03: optional release targeting (body `release` or `?release=`). Validate before mutating.
    let release: string | undefined;
    try {
      release = optionalReleaseName(releaseFromRequest(req, body));
      if (release) await assertOpenRelease(projectId, release);
    } catch (e) {
      return legacyReleaseErrorResponse(e);
    }

    let entries = format ? [] : flattenLocaleJson(payload, languageCode);
    let warnings: { code: string; message: string; path?: string }[] = [];
    let locale: Record<string, string> | undefined;
    if (format) {
      const parsed = syncEntriesFromFile({
        format,
        raw: body.raw as string,
        encoding: typeof body.encoding === 'string' ? body.encoding : undefined,
        languageCode,
      });
      if ('error' in parsed) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      entries = parsed.entries;
      warnings = parsed.warnings;
      locale = parsed.locale;
    }

    const { keyIds, ...result } = await applySyncBatch(projectId, entries, { origin: 'sync' });
    const metaUpdated = await applySyncKeyMeta(projectId, keyMeta.entries);
    let releaseInfo: Record<string, unknown> | undefined;
    if (release) {
      try {
        const attached = await attachKeysToReleaseAndNewerOpen(projectId, release, keyIds);
        releaseInfo = { release, releaseTargets: attached.releases };
      } catch (e) {
        return legacyReleaseErrorResponse(e);
      }
    }
    return NextResponse.json({
      ok: true,
      ...result,
      ...(releaseInfo ?? {}),
      ...(warnings.length ? { warnings } : {}),
      ...(locale ? { locale } : {}),
      ...(keyMeta.entries.length ? { metaUpdated } : {}),
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 });
  }
}
