import { createHmac } from 'crypto';
import prisma from '@/lib/prisma';
import type { Prisma } from '@/generated/prisma/client';

import type { WebhookEvent } from '@/lib/webhook-events';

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
      const res = await fetch(ep.url, {
        method: 'POST',
        headers,
        body: raw,
        signal: AbortSignal.timeout(10_000),
      });
      statusCode = res.status;
      ok = res.ok;
      if (!res.ok) error = `HTTP ${res.status}`;
      else delivered += 1;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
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
