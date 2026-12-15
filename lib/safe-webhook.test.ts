import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import {
  BLOCKED,
  checkWebhookUrl,
  guardedLookup,
  isBlockedAddress,
  sendJson,
  type Resolver,
} from './safe-webhook';

describe('checkWebhookUrl', () => {
  const ok = (raw: string, type: 'slack' | 'teams') => checkWebhookUrl(raw, type);

  it('accepts the Slack and Teams webhook hosts for their own type', () => {
    expect(ok('https://hooks.slack.com/services/T000/B000/XXXX', 'slack')).toMatchObject({
      ok: true,
      host: 'hooks.slack.com',
    });
    expect(ok(' https://hooks.slack.com/services/T0/B1/abc ', 'slack').ok).toBe(true);
    expect(ok('https://hooks.slack.com/triggers/T0/1/abc', 'slack')).toEqual({
      ok: false,
      error: 'invalid_url',
    });
    for (const u of [
      'https://contoso.webhook.office.com/webhookb2/abc@def/IncomingWebhook/x/y',
      'https://outlook.office.com/webhook/abc@def/IncomingWebhook/x/y',
      'https://prod-12.westeurope.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=s',
      'https://abc.12.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/x/triggers/manual/paths/invoke?sig=s',
    ]) {
      expect(ok(u, 'teams').ok, u).toBe(true);
    }
  });

  it('does not cross types', () => {
    expect(ok('https://hooks.slack.com/services/a/b/c', 'teams')).toEqual({
      ok: false,
      error: 'host_not_allowed',
    });
    expect(ok('https://x.webhook.office.com/abc', 'slack').ok).toBe(false);
  });

  it('refuses anything that is not a plain https webhook URL', () => {
    const bad: [unknown, string][] = [
      [undefined, 'invalid_url'],
      [42, 'invalid_url'],
      ['', 'invalid_url'],
      ['   ', 'invalid_url'],
      ['not a url', 'invalid_url'],
      ['https://hooks.slack.com/' + 'a'.repeat(3000), 'invalid_url'],
      ['http://hooks.slack.com/services/a', 'not_https'],
      ['ftp://hooks.slack.com/services/a', 'not_https'],
      ['https://user:pw@hooks.slack.com/services/a', 'invalid_url'],
      ['https://hooks.slack.com:8443/services/a', 'invalid_url'],
      ['https://hooks.slack.com/services/a#frag', 'invalid_url'],
      ['https://hooks.slack.com', 'invalid_url'],
      ['https://hooks.slack.com/', 'invalid_url'],
      ['https://127.0.0.1/services/a', 'host_not_allowed'],
      ['https://2130706433/services/a', 'host_not_allowed'],
      ['https://0x7f.1/services/a', 'host_not_allowed'],
      ['https://[::1]/services/a', 'host_not_allowed'],
      ['https://169.254.169.254/latest/meta-data', 'host_not_allowed'],
      ['https://localhost/services/a', 'host_not_allowed'],
      ['https://hooks.slack.com.evil.example/services/a', 'host_not_allowed'],
      ['https://evilhooks.slack.com/services/a', 'host_not_allowed'],
      ['https://hooks.slack.com@evil.example/services/a', 'invalid_url'],
    ];
    for (const [raw, error] of bad) {
      expect(ok(raw as string, 'slack'), String(raw).slice(0, 60)).toEqual({ ok: false, error });
    }
    for (const u of [
      'https://webhook.office.com/abc',
      'https://evil.example/webhook/abc',
      'https://outlook.office.com/owa/x',
      'https://logic.azure.com/x',
      'https://evil.example/.logic.azure.com/x',
    ]) {
      expect(ok(u, 'teams').ok, u).toBe(false);
    }
  });

  it('normalizes a trailing dot and the case of the host', () => {
    expect(ok('https://HOOKS.slack.com./services/a', 'slack')).toMatchObject({
      ok: true,
      host: 'hooks.slack.com',
    });
  });
});

describe('isBlockedAddress', () => {
  it('blocks private, loopback, link-local, metadata and reserved IPv4', () => {
    for (const ip of [
      '0.0.0.0',
      '10.1.2.3',
      '127.0.0.1',
      '127.255.255.254',
      '100.64.0.1',
      '100.127.255.255',
      '169.254.169.254',
      '169.254.0.1',
      '172.16.0.1',
      '172.31.255.255',
      '192.0.0.8',
      '192.0.2.1',
      '192.88.99.1',
      '192.168.1.1',
      '198.18.0.1',
      '198.19.255.255',
      '198.51.100.7',
      '203.0.113.9',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it('allows public IPv4', () => {
    for (const ip of [
      '8.8.8.8',
      '1.1.1.1',
      '52.84.1.1',
      '100.63.255.255',
      '100.128.0.1',
      '172.15.0.1',
      '172.32.0.1',
      '192.0.3.1',
      '198.20.0.1',
      '169.253.1.1',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });

  it('blocks IPv6 loopback, unspecified, unique-local, link-local, multicast and v4-in-v6 of private hosts', () => {
    for (const ip of [
      '::',
      '::1',
      '::2',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'fe80::1%eth0',
      'fec0::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      '64:ff9b::7f00:1',
      '64:ff9b::a9fe:a9fe',
      '64:ff9b:1::1',
      '2002:7f00:1::1',
      '2002:a9fe:a9fe::1',
      '2001::1',
      '2001:db8::1',
      '100::1',
      '::ffff:0:1',
      '1::1',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it('allows public IPv6, and v4-in-v6 of public hosts', () => {
    for (const ip of [
      '2606:4700:4700::1111',
      '2a00:1450:4001:81b::200e',
      '2001:4860:4860::8888',
      '::ffff:8.8.8.8',
      '64:ff9b::808:808',
      '2002:808:808::1',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });

  it('treats anything that is not an address as blocked', () => {
    for (const ip of [
      '',
      'example.com',
      '1.2.3',
      '999.1.1.1',
      '1.2.3.4.5',
      '::g',
      '1:2:3:4:5:6:7:8:9',
      '1::2::3',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it('parses the full, compressed and dotted IPv6 forms', () => {
    expect(isBlockedAddress('2606:4700:0:0:0:0:0:1111')).toBe(false);
    expect(isBlockedAddress('0:0:0:0:0:0:0:1')).toBe(true);
    expect(isBlockedAddress('0:0:0:0:0:ffff:127.0.0.1')).toBe(true);
    expect(isBlockedAddress('::ffff:8.8.8.8')).toBe(false);
  });
});

describe('guardedLookup', () => {
  const run = (resolve: Resolver, options: { all?: boolean }) =>
    new Promise<any[]>((done) => guardedLookup(resolve)('h.example', options, (...a) => done(a)));

  it('hands back the checked addresses, as a list or a single address', async () => {
    const list = [
      { address: '8.8.8.8', family: 4 },
      { address: '2606:4700:4700::1111', family: 6 },
    ];
    expect(await run(async () => list, { all: true })).toEqual([null, list]);
    expect(await run(async () => list, {})).toEqual([null, '8.8.8.8', 4]);
  });

  it('refuses when any address is not public, or there is none (DNS rebinding, split answers)', async () => {
    for (const list of [
      [
        { address: '8.8.8.8', family: 4 },
        { address: '169.254.169.254', family: 4 },
      ],
      [{ address: '127.0.0.1', family: 4 }],
      [{ address: '::1', family: 6 }],
      [],
    ]) {
      const [err] = await run(async () => list, { all: true });
      expect(err.code).toBe(BLOCKED);
    }
  });

  it('passes resolver errors on, whatever they are', async () => {
    const [e1] = await run(async () => Promise.reject(new Error('ENOTFOUND')), {});
    expect(e1.message).toBe('ENOTFOUND');
    const [e2] = await run(async () => Promise.reject('x'), {});
    expect(e2).toBeInstanceOf(Error);
  });
});

describe('sendJson', () => {
  const URL_OK = new URL('https://hooks.slack.com/services/T0/B0/SECRETTOKEN?x=1');

  function fakeRequest(opts: {
    status?: number;
    error?: NodeJS.ErrnoException;
    hang?: boolean;
    throws?: boolean;
  }) {
    const calls: any[] = [];
    const req: any = new EventEmitter();
    req.end = vi.fn((body: string) => {
      calls.push(['end', body]);
      if (opts.hang) return;
      setImmediate(() => {
        if (opts.error) req.emit('error', opts.error);
        else cbRes();
      });
    });
    req.destroy = vi.fn();
    let cbRes = () => {};
    const request = vi.fn((options: any, cb: (res: any) => void) => {
      if (opts.throws) throw new Error('boom ' + options.path);
      calls.push(['options', options]);
      cbRes = () => cb({ statusCode: opts.status, destroy: res.destroy });
      return req;
    });
    const res = { destroy: vi.fn() };
    return { request: request as any, calls, req, res };
  }

  it('posts JSON to the exact path on port 443 with the guarded lookup, and never reads the response', async () => {
    const f = fakeRequest({ status: 200 });
    const r = await sendJson(URL_OK, '{"a":1}', { request: f.request });
    expect(r).toEqual({ ok: true, status: 200 });
    const options = f.calls[0][1];
    expect(options).toMatchObject({
      hostname: 'hooks.slack.com',
      port: 443,
      path: '/services/T0/B0/SECRETTOKEN?x=1',
      method: 'POST',
      agent: false,
    });
    expect(options.headers).toEqual({ 'Content-Type': 'application/json', 'Content-Length': 7 });
    expect(typeof options.lookup).toBe('function');
    expect(f.calls[1]).toEqual(['end', '{"a":1}']);
    expect(f.res.destroy).toHaveBeenCalled();
  });

  it('classifies the status: 2xx ok, 3xx redirect (never followed), the rest an HTTP error', async () => {
    expect(await sendJson(URL_OK, '{}', { request: fakeRequest({ status: 202 }).request })).toEqual(
      { ok: true, status: 202 },
    );
    expect(await sendJson(URL_OK, '{}', { request: fakeRequest({ status: 302 }).request })).toEqual(
      { ok: false, error: 'redirect', status: 302 },
    );
    expect(await sendJson(URL_OK, '{}', { request: fakeRequest({ status: 404 }).request })).toEqual(
      { ok: false, error: 'http_error', status: 404 },
    );
    expect(await sendJson(URL_OK, '{}', { request: fakeRequest({}).request })).toEqual({
      ok: false,
      error: 'http_error',
      status: 0,
    });
  });

  it('maps connection errors to codes and never leaks the URL', async () => {
    const blocked = await sendJson(URL_OK, '{}', {
      request: fakeRequest({ error: Object.assign(new Error('x'), { code: BLOCKED }) }).request,
    });
    expect(blocked).toEqual({ ok: false, error: 'blocked_address' });
    const net = await sendJson(URL_OK, '{}', {
      request: fakeRequest({
        error: Object.assign(
          new Error('connect ECONNREFUSED hooks.slack.com/services/T0/B0/SECRETTOKEN'),
          { code: 'ECONNREFUSED' },
        ),
      }).request,
    });
    expect(net).toEqual({ ok: false, error: 'network' });
    const thrown = await sendJson(URL_OK, '{}', { request: fakeRequest({ throws: true }).request });
    expect(thrown).toEqual({ ok: false, error: 'network' });
    for (const r of [blocked, net, thrown]) expect(JSON.stringify(r)).not.toContain('SECRETTOKEN');
  });

  it('gives up after the timeout and destroys the request', async () => {
    vi.useFakeTimers();
    const f = fakeRequest({ hang: true });
    const p = sendJson(URL_OK, '{}', { request: f.request, timeoutMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    expect(await p).toEqual({ ok: false, error: 'timeout' });
    expect(f.req.destroy).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('settles once: an error after the response is ignored', async () => {
    const f = fakeRequest({ status: 200 });
    const p = sendJson(URL_OK, '{}', { request: f.request });
    await p;
    f.req.emit('error', new Error('late'));
    expect(await p).toEqual({ ok: true, status: 200 });
  });

  it('refuses a too large body without connecting', async () => {
    const f = fakeRequest({ status: 200 });
    expect(await sendJson(URL_OK, 'x'.repeat(31_000), { request: f.request })).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(await sendJson(URL_OK, 'abcdef', { request: f.request, maxBodyBytes: 5 })).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(f.request).not.toHaveBeenCalled();
  });

  it('refuses http and IP literals even when called directly', async () => {
    const f = fakeRequest({ status: 200 });
    for (const u of ['http://hooks.slack.com/a', 'https://127.0.0.1/a', 'https://[::1]/a']) {
      expect(await sendJson(new URL(u), '{}', { request: f.request })).toEqual({
        ok: false,
        error: 'blocked_address',
      });
    }
    expect(f.request).not.toHaveBeenCalled();
  });

  it('resolves with the system resolver by default: localhost is refused', async () => {
    const r = await sendJson(new URL('https://localhost/services/a'), '{}', { timeoutMs: 3000 });
    expect(r).toEqual({ ok: false, error: 'blocked_address' });
  });

  it('uses the real https stack by default (a blocked name fails before any connection)', async () => {
    const r = await sendJson(URL_OK, '{}', {
      resolve: async () => [{ address: '127.0.0.1', family: 4 }],
      timeoutMs: 3000,
    });
    expect(r).toEqual({ ok: false, error: 'blocked_address' });
  });
});
