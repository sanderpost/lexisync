export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import prisma from '@/lib/prisma';
import { requireSessionProject } from '@/lib/dashboard-auth';
import { putScreenshot } from '@/lib/screenshot-storage';
import {
  SCREENSHOT_MAX_BYTES,
  checkUpload,
  parseRect,
  screenshotPath,
  screenshotUrl,
  storedRect,
  type ScreenshotDto,
} from '@/lib/editor-v2/screenshots';

type Ctx = { params: Promise<{ projectId: string }> };

const SELECT = {
  id: true,
  width: true,
  height: true,
  contentType: true,
  bytes: true,
  createdAt: true,
} as const;

type Row = {
  id: string;
  width: number;
  height: number;
  contentType: string;
  bytes: number;
  createdAt: Date;
};

function dto(projectId: string, r: Row, extra: Partial<ScreenshotDto> = {}): ScreenshotDto {
  return {
    id: r.id,
    width: r.width,
    height: r.height,
    contentType: r.contentType,
    bytes: r.bytes,
    createdAt: r.createdAt.toISOString(),
    url: screenshotUrl(projectId, r.id),
    ...extra,
  };
}

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function keyInProject(projectId: string, keyId: string) {
  if (!keyId) return null;
  return prisma.key.findFirst({
    where: { id: keyId, namespace: { projectId } },
    select: { id: true },
  });
}

const rectJson = (rect: unknown) =>
  rect === null ? Prisma.JsonNull : (rect as Prisma.InputJsonValue);

/**
 * Editor v2 (ED-18) screenshots.
 * GET ?keyId= → the key's screenshots with their highlight;
 * GET ?all=1 → the project's latest 50 (to link an existing one).
 */
export async function GET(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'read');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const q = new URL(req.url).searchParams;
  if (q.get('all')) {
    const rows = await prisma.screenshot.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: { ...SELECT, _count: { select: { keys: true } } },
    });
    return NextResponse.json({
      screenshots: rows.map((r) => dto(projectId, r, { keyCount: r._count.keys })),
    });
  }
  const keyId = q.get('keyId') || '';
  if (!keyId) return bad('keyId required');
  if (!(await keyInProject(projectId, keyId))) return bad('Key not found', 404);
  const links = await prisma.keyScreenshot.findMany({
    where: { keyId, screenshot: { projectId } },
    orderBy: [{ createdAt: 'asc' }, { screenshotId: 'asc' }],
    select: { rect: true, screenshot: { select: SELECT } },
  });
  return NextResponse.json({
    screenshots: links.map((l) => dto(projectId, l.screenshot, { rect: storedRect(l.rect) })),
  });
}

/**
 * POST multipart { file, keyId, rect? (JSON) } → stores the image privately
 * and links it to the key. PNG, JPEG or WebP (checked on content), max 5 MB.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const declared = Number(req.headers.get('content-length') || 0);
  // Multipart overhead is small; refuse clearly oversized bodies before reading them.
  if (declared > SCREENSHOT_MAX_BYTES + 64 * 1024) return bad('File too large (max 5 MB)', 413);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !file || typeof file === 'string') return bad('file required');
  let rect: ReturnType<typeof parseRect> = undefined;
  const rawRect = form.get('rect');
  if (typeof rawRect === 'string' && rawRect) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawRect);
    } catch {
      return bad('rect must be JSON');
    }
    rect = parseRect(parsed);
    if (rect && 'error' in rect) return bad(rect.error);
  }
  const key = await keyInProject(projectId, String(form.get('keyId') || ''));
  if (!key) return bad('Key not found', 404);
  const buf = new Uint8Array(await file.arrayBuffer());
  const check = checkUpload(buf);
  if (!check.ok) {
    return check.error === 'too_large'
      ? bad('File too large (max 5 MB)', 413)
      : bad(check.error === 'empty' ? 'Empty file' : 'Only PNG, JPEG or WebP', 415);
  }
  const id = randomUUID();
  const stored = await putScreenshot(
    screenshotPath(projectId, id, check.info.type),
    buf,
    check.info.type,
  ).catch(() => null);
  if (!stored) return bad('Storage failed', 502);
  const row = await prisma.screenshot.create({
    data: {
      id,
      projectId,
      path: stored,
      width: check.info.width,
      height: check.info.height,
      contentType: check.info.type,
      bytes: buf.length,
      createdBy: auth.actor.userId,
      keys: { create: { keyId: key.id, ...(rect !== undefined ? { rect: rectJson(rect) } : {}) } },
    },
    select: SELECT,
  });
  return NextResponse.json(
    { screenshot: dto(projectId, row, { rect: (rect as ScreenshotDto['rect']) ?? null }) },
    { status: 201 },
  );
}

/**
 * PATCH { screenshotId, keyId, rect? } → links an existing screenshot of this
 * project to the key, or changes the highlight of an existing link
 * (rect null clears it; omitted keeps it).
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const screenshotId = typeof body?.screenshotId === 'string' ? body.screenshotId : '';
  if (!screenshotId) return bad('screenshotId required');
  const rect = parseRect(body?.rect);
  if (rect && 'error' in rect) return bad(rect.error);
  const key = await keyInProject(projectId, typeof body?.keyId === 'string' ? body.keyId : '');
  if (!key) return bad('Key not found', 404);
  const shot = await prisma.screenshot.findFirst({
    where: { id: screenshotId, projectId },
    select: SELECT,
  });
  if (!shot) return bad('Screenshot not found', 404);
  const set = rect !== undefined ? { rect: rectJson(rect) } : {};
  const link = await prisma.keyScreenshot.upsert({
    where: { keyId_screenshotId: { keyId: key.id, screenshotId } },
    create: { keyId: key.id, screenshotId, ...set },
    update: set,
    select: { rect: true },
  });
  return NextResponse.json({ screenshot: dto(projectId, shot, { rect: storedRect(link.rect) }) });
}

/** DELETE ?keyId&screenshotId → unlinks it from the key (the image itself stays). */
export async function DELETE(req: Request, ctx: Ctx) {
  const { projectId } = await ctx.params;
  const auth = await requireSessionProject(projectId, 'keys.write');
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const q = new URL(req.url).searchParams;
  const screenshotId = q.get('screenshotId') || '';
  const keyId = q.get('keyId') || '';
  if (!screenshotId || !keyId) return bad('keyId and screenshotId required');
  const res = await prisma.keyScreenshot.deleteMany({
    where: { keyId, screenshotId, screenshot: { projectId } },
  });
  if (!res.count) return bad('Link not found', 404);
  return NextResponse.json({ ok: true });
}
