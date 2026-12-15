import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  webhookEndpoint: { findMany: vi.fn() },
  webhookDelivery: { create: vi.fn(async (_a: any) => ({})) },
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
const send = vi.hoisted(() => vi.fn((..._a: any[]) => undefined as any));
vi.mock('@/lib/safe-webhook', () => ({ sendWebhook: send }));

import { createHmac } from 'crypto';
import { dispatchWebhooks } from './webhooks';

const endpoint = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  url: 'https://hooks.example.com/in?token=SECRETTOKEN',
  secret: 'shh',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('dispatchWebhooks', () => {
  it('sends through the SSRF-guarded sender with the signature and records the delivery', async () => {
    db.webhookEndpoint.findMany.mockResolvedValue([endpoint()]);
    send.mockResolvedValue({ ok: true, status: 200 });
    const r = await dispatchWebhooks('p1', 'publish', { a: 1 });
    expect(r).toEqual({ delivered: 1 });
    const [url, raw, headers] = send.mock.calls[0];
    expect(url).toBeInstanceOf(URL);
    expect(headers['X-LexiSync-Event']).toBe('publish');
    expect(headers['X-LexiSync-Signature']).toBe(
      `sha256=${createHmac('sha256', 'shh').update(raw).digest('hex')}`,
    );
    expect(db.webhookDelivery.create.mock.calls[0][0].data).toMatchObject({
      endpointId: 'e1',
      statusCode: 200,
      ok: true,
      error: null,
    });
  });

  it('stores short codes for failures and never the URL', async () => {
    const cases: [any, string, number | null][] = [
      [{ ok: false, error: 'blocked_address' }, 'blocked_address', null],
      [{ ok: false, error: 'redirect', status: 302 }, 'redirect', 302],
      [{ ok: false, error: 'http_error', status: 500 }, 'HTTP 500', 500],
      [{ ok: false, error: 'timeout' }, 'timeout', null],
      [{ ok: false, error: 'network' }, 'network', null],
    ];
    for (const [result, error, statusCode] of cases) {
      db.webhookEndpoint.findMany.mockResolvedValue([endpoint()]);
      send.mockResolvedValue(result);
      db.webhookDelivery.create.mockClear();
      expect(await dispatchWebhooks('p1', 'publish', {})).toEqual({ delivered: 0 });
      const data = db.webhookDelivery.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ ok: false, error, statusCode });
      expect(JSON.stringify(data.error)).not.toContain('SECRETTOKEN');
    }
  });

  it('records invalid_url for a stored value that is not a URL, and carries on with the next endpoint', async () => {
    db.webhookEndpoint.findMany.mockResolvedValue([
      endpoint({ id: 'bad', url: 'not a url' }),
      endpoint({ id: 'good' }),
    ]);
    send.mockResolvedValue({ ok: true, status: 200 });
    expect(await dispatchWebhooks('p1', 'publish', {})).toEqual({ delivered: 1 });
    expect(
      db.webhookDelivery.create.mock.calls.map((c: any) => [c[0].data.endpointId, c[0].data.error]),
    ).toEqual([
      ['bad', 'invalid_url'],
      ['good', null],
    ]);
  });

  it('sends no signature header when the endpoint has no secret', async () => {
    db.webhookEndpoint.findMany.mockResolvedValue([endpoint({ secret: null })]);
    send.mockResolvedValue({ ok: true, status: 200 });
    await dispatchWebhooks('p1', 'publish', {});
    expect(send.mock.calls[0][2]).not.toHaveProperty('X-LexiSync-Signature');
  });

  it('does nothing without endpoints', async () => {
    db.webhookEndpoint.findMany.mockResolvedValue([]);
    expect(await dispatchWebhooks('p1', 'publish', {})).toEqual({ delivered: 0 });
    expect(send).not.toHaveBeenCalled();
  });
});
