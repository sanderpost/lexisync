import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-admin';
import {
  DEFAULT_AI_PRICING,
  getAiPricing,
  getAiPricingForAdmin,
  parseAiPricing,
  setAiApiKey,
  setAiPricing,
  type AiPricingConfig,
} from '@/lib/ai-pricing';
import { writeAuditLog } from '@/lib/audit-log';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = await requirePlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const pricing = await getAiPricingForAdmin();
  return NextResponse.json({
    pricing,
    defaults: DEFAULT_AI_PRICING,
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

  let body: Partial<AiPricingConfig> & { apiKey?: string | null };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { apiKey, apiKeyConfigured: _c, apiKeyMasked: _m, ...rest } = body;
  const merged = parseAiPricing({ ...(await getAiPricing({ fresh: true })), ...rest });
  if (merged.inputUsdPerMTok > 100 || merged.outputUsdPerMTok > 100) {
    return NextResponse.json(
      { error: 'Rates look unrealistic (> $100 / 1M tokens)' },
      { status: 400 },
    );
  }

  const pricing = await setAiPricing(merged, admin.id);
  if (apiKey !== undefined) {
    await setAiApiKey(apiKey, admin.id);
  }

  try {
    await writeAuditLog({
      action: 'admin.ai_pricing.update',
      actorUserId: admin.id,
      actorEmail: admin.email,
      meta: {
        pricing: {
          ...pricing,
          apiKeyUpdated: apiKey !== undefined && apiKey !== null && apiKey !== '',
        },
      },
    });
  } catch {
    /* best-effort */
  }

  const full = await getAiPricingForAdmin();
  return NextResponse.json({ ok: true, pricing: full });
}
