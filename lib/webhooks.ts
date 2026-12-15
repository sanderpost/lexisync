import { createHmac } from 'crypto';
import prisma from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';

import type { WebhookEvent } from '@/lib/webhook-events';
import { sendWebhook } from '@/lib/safe-webhook';

export type { WebhookEvent };

export async function dispatchWebhooks(
  projectId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>,
) {
  const endpoints = await prisma.webhookEndpoint.findMany({
    where: {
      projectId,
      enabled: true,
      events: { has: event },
    },
  });
  if (!endpoints.length) return { delivered: 0 };

  const body = {
    event,
    projectId,
    timestamp: new Date().toISOString(),
    data: payload,
  };
  const raw = JSON.stringify(body);
  let delivered = 0;

  for (const ep of endpoints) {
    let statusCode: number | null = null;
    let ok = false;
    let error: string | null = null;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-LexiSync-Event': event,
      };
      if (ep.secret) {
        const sig = createHmac('sha256', ep.secret).update(raw).digest('hex');
        headers['X-LexiSync-Signature'] = `sha256=${sig}`;
      }
      // SSRF guard: public addresses only (unless WEBHOOK_ALLOW_PRIVATE_HOSTS), no redirects.
      // The URL is never logged; failures are stored as short codes.
      const res = await sendWebhook(new URL(ep.url), raw, headers);
      if (res.ok) {
        statusCode = res.status;
        ok = true;
        delivered += 1;
      } else {
        statusCode = res.status ?? null;
        error = res.error === 'http_error' ? `HTTP ${res.status}` : res.error;
      }
    } catch {
      // Only a stored value that is no longer a URL can throw here: sendWebhook never throws.
      error = 'invalid_url';
    }
    await prisma.webhookDelivery.create({
      data: {
        endpointId: ep.id,
        event,
        payload: body as Prisma.InputJsonValue,
        statusCode,
        ok,
        error,
      },
    });
  }
  return { delivered };
}
