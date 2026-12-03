import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import {
  DEFAULT_AI_SETTINGS,
  getAiSettings,
  getAiSettingsForAdmin,
  parseAiSettings,
  setAiApiKey,
  setAiSettings,
  type AiSettings,
} from '@/lib/ai-settings';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const settings = await getAiSettingsForAdmin();
  return NextResponse.json({
    settings,
    defaults: DEFAULT_AI_SETTINGS,
    envHints: {
      hasEnvOpenAIKey: Boolean(process.env.OPENAI_API_KEY || process.env.AI_GATEWAY_API_KEY),
      nodeEnv: process.env.NODE_ENV,
      cdnStorage: process.env.CDN_STORAGE || (process.env.BLOB_READ_WRITE_TOKEN ? 'blob' : 'fs'),
    },
  });
}

export async function PUT(req: Request) {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  let body: Partial<AiSettings> & { apiKey?: string | null };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { apiKey, apiKeyConfigured: _c, apiKeyMasked: _m, ...rest } = body;
  const merged = parseAiSettings({ ...(await getAiSettings({ fresh: true })), ...rest });

  const settings = await setAiSettings(merged, admin.id);
  if (apiKey !== undefined) {
    await setAiApiKey(apiKey, admin.id);
  }

  try {
    await writeAuditLog({
      action: 'admin.ai_settings.update',
      actorUserId: admin.id,
      actorEmail: admin.email,
      meta: {
        settings: {
          ...settings,
          apiKeyUpdated: apiKey !== undefined && apiKey !== null && apiKey !== '',
        },
      },
    });
  } catch {
    /* best-effort */
  }

  const full = await getAiSettingsForAdmin();
  return NextResponse.json({ ok: true, settings: full });
}
