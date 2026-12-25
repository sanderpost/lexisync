import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { hasScope, type AuthOrg } from '@/lib/auth';
import { resolveCaller } from '@/lib/authz';
import { getSession } from '@/lib/session';
import {
  publishWithAudit,
  listPublishEvents,
  listManifests,
  rollbackPublish,
} from '@/lib/publish-audit';
import { drainOutbox } from '@/lib/outbox';
import { legacyReleaseErrorResponse } from '@/lib/source-releases-http';
import { SourceReleaseError } from '@/lib/source-releases';
import { legacyVariantErrorResponse } from '@/lib/variants-http';
import { VariantError } from '@/lib/variants';
import { publicCdnBase, publicCdnBaseForRequest, publicCdnSliceUrl } from '@/lib/cdn-paths';

type SampleUrl = { tag: string; hash: string; language: string; namespace: string };

/**
 * BUG-06: move a public CDN URL onto the request's public CDN base (reverse proxy /
 * dedicated host) and never leak the internal storage route (/api/cdn-files).
 */
function rebaseCdnUrl(url: string, cdnBase: string): string {
  const from = publicCdnBase();
  if (url.startsWith(`${from}/`)) return `${cdnBase}/${url.slice(from.length + 1)}`;
  return url;
}

function rebaseSampleUrls(samples: SampleUrl[] | undefined, cdnBase: string): SampleUrl[] {
  return (samples || []).map((s) => ({
    ...s,
    tag: rebaseCdnUrl(s.tag, cdnBase),
    hash: rebaseCdnUrl(s.hash, cdnBase),
  }));
}

function rebaseManifestUrls<T extends { cdnUrls?: { tag: string; immutable: string }[] }>(
  manifests: T[],
  req: Request,
): T[] {
  const base = publicCdnBaseForRequest(req);
  return manifests.map((m) =>
    m.cdnUrls
      ? {
          ...m,
          cdnUrls: m.cdnUrls.map((u) => ({
            ...u,
            tag: rebaseCdnUrl(u.tag, base),
            immutable: rebaseCdnUrl(u.immutable, base),
          })),
        }
      : m,
  );
}

async function actorFromRequest(req: Request, hasApiKey: boolean) {
  const session = await getSession();
  if (session.isLoggedIn && session.userId) {
    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    return {
      userId: session.userId,
      userEmail: user?.email || session.email || null,
      userName: user?.name || null,
      source: 'dashboard' as const,
    };
  }
  return {
    userId: null,
    userEmail: null,
    userName: null,
    source: hasApiKey ? ('api' as const) : ('dashboard' as const),
  };
}

/** Who calls (dashboard session or API key) and may they do `action` (P2-02)? */
async function resolveOrg(
  req: Request,
  action: 'publish' | 'read',
): Promise<(AuthOrg | { id: string }) | { error: NextResponse }> {
  const caller = await resolveCaller(req, action);
  if ('error' in caller) return caller;
  return caller.org ?? { id: caller.organizationId };
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      projectId,
      version,
      languages,
      idempotencyKey,
      action,
      manifestId,
      targetVersion,
      onlyApproved,
      variants,
      force,
    } = body as {
      projectId?: string;
      version?: string;
      languages?: string[];
      idempotencyKey?: string;
      onlyApproved?: boolean;
      variants?: unknown;
      /** BUG-06: re-publish even if nothing changed since the last publication. */
      force?: boolean;
      /** publish (default) | rollback | retry_outbox */
      action?: string;
      manifestId?: string;
      targetVersion?: string;
    };

    const org = await resolveOrg(req, 'publish');
    if ('error' in org) return org.error;

    // Scoped key checks
    if ('scopes' in org && org.scopes) {
      if (
        (action === 'rollback' || !action || action === 'publish') &&
        !hasScope(org as AuthOrg, 'publish')
      ) {
        return NextResponse.json({ error: 'Missing scope: publish' }, { status: 403 });
      }
    }

    if (action === 'retry_outbox') {
      const results = await drainOutbox(20);
      return NextResponse.json({ ok: true, results });
    }

    if (action === 'rollback') {
      if (!manifestId) {
        return NextResponse.json({ error: 'manifestId required for rollback' }, { status: 400 });
      }
      const manifest = await prisma.publicationManifest.findFirst({
        where: {
          id: manifestId,
          project: { organizationId: org.id },
        },
      });
      if (!manifest) return NextResponse.json({ error: 'Manifest not found' }, { status: 404 });

      const actor = await actorFromRequest(req, 'scopes' in org);
      const result = await rollbackPublish(manifestId, actor, targetVersion);
      const rollbackBase = publicCdnBaseForRequest(req);
      return NextResponse.json({
        ok: true,
        action: 'rollback',
        ...result,
        sampleUrls: rebaseSampleUrls(result.sampleUrls, rollbackBase),
        note: 'CDN restored from prior manifest snapshots without editing working-copy translations.',
      });
    }

    if (!projectId || !version || !String(version).trim()) {
      return NextResponse.json({ error: 'projectId and version required' }, { status: 400 });
    }
    if (version === 'latest') {
      return NextResponse.json(
        { error: 'version "latest" is reserved for the working copy' },
        { status: 400 },
      );
    }
    if (version === 'current') {
      return NextResponse.json(
        {
          error:
            'version "current" is the working copy. Publish to a named tag (e.g. "production") instead.',
        },
        { status: 400 },
      );
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
    });
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    if (variants !== undefined && !Array.isArray(variants)) {
      return NextResponse.json({ error: 'variants must be an array of slugs' }, { status: 400 });
    }

    const actor = await actorFromRequest(req, 'scopes' in org);
    const result = await publishWithAudit(projectId, String(version).trim(), actor, languages, {
      idempotencyKey,
      onlyApproved: onlyApproved === true,
      variants: variants as string[] | undefined,
      force: force === true,
    });

    const cdnBase = publicCdnBaseForRequest(req);
    const firstNs = result.namespaces[0] || 'common';
    const firstLng = result.languages[0] || 'en';
    const sample = result.sampleUrls?.[0];

    return NextResponse.json({
      ok: true,
      ...result,
      sampleUrls: rebaseSampleUrls(result.sampleUrls, cdnBase),
      cdnBase,
      cdnTagUrl: publicCdnSliceUrl(cdnBase, projectId, result.version, firstLng, firstNs),
      cdnImmutableUrl: sample ? rebaseCdnUrl(sample.hash, cdnBase) : undefined,
      cdnLanguagesUrl: `${cdnBase}/${projectId}/${result.version}/languages`,
      note: 'Published via PublicationManifest + outbox. Retry with same idempotencyKey is safe.',
    });
  } catch (e) {
    // SR-04: archived source releases reject publish/rollback with 409.
    if (e instanceof SourceReleaseError) return legacyReleaseErrorResponse(e);
    if (e instanceof VariantError) return legacyVariantErrorResponse(e);
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Internal Server Error' },
      { status: 500 },
    );
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');
    if (!projectId) {
      return NextResponse.json({ error: 'projectId required' }, { status: 400 });
    }

    const org = await resolveOrg(req, 'read');
    if ('error' in org) return org.error;

    const project = await prisma.project.findFirst({
      where: { id: projectId, organizationId: org.id },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const wantAudit = searchParams.get('audit') === '1' || searchParams.get('audit') === 'true';
    if (wantAudit) {
      const events = await listPublishEvents(projectId, Number(searchParams.get('limit') || 50));
      return NextResponse.json({ events });
    }

    if (searchParams.get('manifests') === '1') {
      const manifests = await listManifests(projectId, Number(searchParams.get('limit') || 30));
      return NextResponse.json({ manifests: rebaseManifestUrls(manifests, req) });
    }

    const manifestId = searchParams.get('manifestId');
    if (manifestId) {
      const manifest = await prisma.publicationManifest.findFirst({
        where: { id: manifestId, projectId },
        include: {
          entries: {
            orderBy: [{ namespace: 'asc' }, { identifier: 'asc' }, { languageCode: 'asc' }],
          },
        },
      });
      if (!manifest) return NextResponse.json({ error: 'Manifest not found' }, { status: 404 });
      return NextResponse.json({
        manifest: {
          id: manifest.id,
          version: manifest.version,
          status: manifest.status,
          source: manifest.source,
          languages: manifest.languages,
          namespaces: manifest.namespaces,
          entryCount: manifest.entryCount,
          restoredFromId: manifest.restoredFromId,
          actorEmail: manifest.actorEmail,
          actorName: manifest.actorName,
          publishedAt: manifest.publishedAt?.toISOString() || null,
          createdAt: manifest.createdAt.toISOString(),
          error: manifest.error,
          entries: manifest.entries.map((e) => ({
            id: e.id,
            keyId: e.keyId,
            namespace: e.namespace,
            identifier: e.identifier,
            languageCode: e.languageCode,
            value: e.value,
            valueHash: e.valueHash,
            translationRevisionId: e.translationRevisionId,
            sourceRevisionId: e.sourceRevisionId,
          })),
        },
      });
    }

    const compareA = searchParams.get('compareA');
    const compareB = searchParams.get('compareB');
    if (compareA && compareB) {
      const [a, b] = await Promise.all([
        prisma.publicationManifest.findFirst({
          where: { id: compareA, projectId },
          include: { entries: true },
        }),
        prisma.publicationManifest.findFirst({
          where: { id: compareB, projectId },
          include: { entries: true },
        }),
      ]);
      if (!a || !b) return NextResponse.json({ error: 'Manifest not found' }, { status: 404 });

      const keyOf = (e: { namespace: string; identifier: string; languageCode: string }) =>
        `${e.namespace}\0${e.identifier}\0${e.languageCode}`;
      const mapA = new Map(a.entries.map((e) => [keyOf(e), e]));
      const mapB = new Map(b.entries.map((e) => [keyOf(e), e]));
      const keys = new Set([...mapA.keys(), ...mapB.keys()]);
      const added: unknown[] = [];
      const removed: unknown[] = [];
      const changed: unknown[] = [];
      for (const k of keys) {
        const ea = mapA.get(k);
        const eb = mapB.get(k);
        if (ea && !eb) {
          removed.push({
            namespace: ea.namespace,
            identifier: ea.identifier,
            languageCode: ea.languageCode,
            value: ea.value,
          });
        } else if (!ea && eb) {
          added.push({
            namespace: eb.namespace,
            identifier: eb.identifier,
            languageCode: eb.languageCode,
            value: eb.value,
          });
        } else if (ea && eb && ea.valueHash !== eb.valueHash) {
          changed.push({
            namespace: ea.namespace,
            identifier: ea.identifier,
            languageCode: ea.languageCode,
            from: ea.value,
            to: eb.value,
          });
        }
      }
      return NextResponse.json({
        a: {
          id: a.id,
          version: a.version,
          createdAt: a.createdAt.toISOString(),
          entryCount: a.entryCount,
        },
        b: {
          id: b.id,
          version: b.version,
          createdAt: b.createdAt.toISOString(),
          entryCount: b.entryCount,
        },
        summary: {
          added: added.length,
          removed: removed.length,
          changed: changed.length,
          unchanged: keys.size - added.length - removed.length - changed.length,
        },
        added: added.slice(0, 200),
        removed: removed.slice(0, 200),
        changed: changed.slice(0, 200),
      });
    }

    const rows = await prisma.publishedCatalog.findMany({
      where: { projectId },
      select: { version: true, languageCode: true, namespace: true, publishedAt: true },
      orderBy: { publishedAt: 'desc' },
    });

    const byVersion = new Map<
      string,
      { version: string; publishedAt: string; languages: Set<string>; namespaces: Set<string> }
    >();
    for (const r of rows) {
      let v = byVersion.get(r.version);
      if (!v) {
        v = {
          version: r.version,
          publishedAt: r.publishedAt.toISOString(),
          languages: new Set(),
          namespaces: new Set(),
        };
        byVersion.set(r.version, v);
      }
      v.languages.add(r.languageCode);
      v.namespaces.add(r.namespace);
    }

    const [events, manifests] = await Promise.all([
      listPublishEvents(projectId, 20),
      listManifests(projectId, 20),
    ]);
    const publicManifests = rebaseManifestUrls(manifests, req);

    return NextResponse.json({
      versions: [...byVersion.values()].map((v) => ({
        version: v.version,
        publishedAt: v.publishedAt,
        languages: [...v.languages],
        namespaces: [...v.namespaces],
      })),
      audit: events,
      manifests: publicManifests,
    });
  } catch {
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
