import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { EventEmitter } from 'events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOW_PRIVATE_ENV,
  BLOCKED,
  MAX_PROJECT_WEBHOOK_BYTES,
  MAX_URL_LENGTH,
  checkProjectWebhookUrl,
  TEAMS_EXTRA_HOSTS_ENV,
  checkWebhookUrl,
  isAddressPermitted,
  isBlockedAddress,
  parseHostPatterns,
  parsePrivateAllow,
  sendWebhook,
  type Resolver,
} from './safe-webhook';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('address ranges blocked for project webhooks', () => {
  const blocked: Record<string, string[]> = {
    'this network / unspecified': ['0.0.0.0', '0.1.2.3', '::'],
    private: ['10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', 'fc00::1', 'fd12:3456::1'],
    loopback: ['127.0.0.1', '127.255.255.254', '::1'],
    'link-local': ['169.254.1.1', 'fe80::1', 'fe80::1%eth0'],
    CGNAT: ['100.64.0.1', '100.127.255.254'],
    'cloud metadata': [
      '169.254.169.254',
      '169.254.170.2',
      '168.63.129.16',
      '100.100.100.200',
      '192.0.0.192',
      'fd00:ec2::254',
    ],
    'multicast / reserved': [
      '224.0.0.1',
      '239.255.255.250',
      '240.0.0.1',
      '255.255.255.255',
      'ff02::1',
    ],
    'documentation / benchmarking': [
      '192.0.2.1',
      '198.51.100.1',
      '203.0.113.1',
      '198.18.0.1',
      '2001:db8::1',
    ],
    'IPv4-mapped IPv6': [
      '::ffff:127.0.0.1',
      '::ffff:10.1.2.3',
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
    ],
    'IPv4-compatible IPv6': ['::127.0.0.1', '::7f00:1', '::a00:1', '0:0:0:0:0:0:7f00:1'],
    'IPv6 forms that carry IPv4': ['64:ff9b::7f00:1', '2002:7f00:1::1', '2002:a9fe:a9fe::1'],
  };
  for (const [name, list] of Object.entries(blocked)) {
    it(`blocks ${name}`, () => {
      for (const ip of list) expect(isBlockedAddress(ip), ip).toBe(true);
    });
  }

  it('allows public addresses', () => {
    for (const ip of [
      '8.8.8.8',
      '1.1.1.1',
      '93.184.216.34',
      '2606:4700:4700::1111',
      '::ffff:8.8.8.8',
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });
});

describe('WEBHOOK_ALLOW_PRIVATE_HOSTS', () => {
  it('parses host names, wildcards, addresses and CIDRs, and ignores junk', () => {
    const a = parsePrivateAllow(
      ' Hooks.Internal , *.corp.example, 10.0.0.0/8, fd00::/8, 192.168.1.5, [::1], bad/xx, 10.0.0.0/33, 10.0.0.0/8/8, 999.1.1.1/8, http://x, bad_host! ',
    );
    expect(a.hosts).toEqual(['hooks.internal', '*.corp.example']);
    expect(a.cidrs).toHaveLength(4);
    expect(parsePrivateAllow(undefined)).toEqual({ hosts: [], cidrs: [] });
  });

  it('caches parsed values without growing forever, and parses the same text the same way', () => {
    const first = parsePrivateAllow('cache.example.');
    expect(parsePrivateAllow('cache.example.')).toBe(first);
    for (let i = 0; i < 12; i += 1) parsePrivateAllow(`h${i}.example`);
    expect(parsePrivateAllow('cache.example.')).toEqual(first);
    expect(first.hosts).toEqual(['cache.example']);
  });

  const permitted = (host: string, address: string, env: string) =>
    isAddressPermitted(host, address, parsePrivateAllow(env));

  it('permits nothing internal by default, and public addresses always', () => {
    expect(permitted('a.example', '10.0.0.1', '')).toBe(false);
    expect(permitted('localhost', '127.0.0.1', '')).toBe(false);
    expect(permitted('a.example', '8.8.8.8', '')).toBe(true);
  });

  it('permits an address inside an allowed CIDR, v4 and v6, also when mapped', () => {
    const env = '10.1.0.0/16,fd00::/8,127.0.0.1';
    expect(permitted('x', '10.1.2.3', env)).toBe(true);
    expect(permitted('x', '::ffff:10.1.2.3', env)).toBe(true);
    expect(permitted('x', '10.2.0.1', env)).toBe(false);
    expect(permitted('x', 'fd12::1', env)).toBe(true);
    expect(permitted('x', 'fe80::1', env)).toBe(false);
    expect(permitted('x', '127.0.0.1', env)).toBe(true);
    expect(permitted('x', '127.0.0.2', env)).toBe(false);
    expect(permitted('x', '::ffff:10.1.2.3', '::ffff:10.1.0.0/112')).toBe(true);
  });

  it('permits a host name entry (and its wildcard) for internal addresses, not other names', () => {
    const env = 'hooks.internal,*.corp.example';
    expect(permitted('hooks.internal', '10.0.0.7', env)).toBe(true);
    expect(permitted('HOOKS.internal.', '192.168.0.7', env)).toBe(true);
    expect(permitted('a.corp.example', '172.16.0.7', env)).toBe(true);
    expect(permitted('corp.example', '172.16.0.7', env)).toBe(false);
    expect(permitted('evil.example', '10.0.0.7', env)).toBe(false);
    expect(permitted('hooks.internal.evil.example', '10.0.0.7', env)).toBe(false);
  });

  it('never opens cloud metadata through a host name, only through an explicit CIDR', () => {
    expect(permitted('hooks.internal', '169.254.169.254', 'hooks.internal')).toBe(false);
    expect(permitted('hooks.internal', '::ffff:169.254.169.254', 'hooks.internal')).toBe(false);
    expect(permitted('hooks.internal', 'fd00:ec2::254', 'hooks.internal')).toBe(false);
    expect(permitted('x', '169.254.169.254', '169.254.169.254/32')).toBe(true);
  });
});

describe('sendWebhook', () => {
  const pub: Resolver = async () => [{ address: '93.184.216.34', family: 4 }];

  // Emulates Node: calls the lookup option once and "connects" to what it returns.
  function fakeRequest(status = 200) {
    const connected: string[] = [];
    const seen: any[] = [];
    const request = vi.fn((options: any, cb: (res: any) => void) => {
      seen.push(options);
      const req: any = new EventEmitter();
      req.destroy = vi.fn();
      req.end = () => {
        options.lookup(options.hostname, {}, (err: any, address: string) => {
          if (err) return req.emit('error', err);
          connected.push(address);
          cb({ statusCode: status, destroy: vi.fn() });
        });
      };
      return req;
    });
    return { request: request as any, connected, seen };
  }

  it('posts to a public host over https or http on any port, with the given headers', async () => {
    for (const [u, port] of [
      ['https://hooks.example.com/in?x=1', 443],
      ['http://hooks.example.com/in', 80],
      ['https://hooks.example.com:8443/in', 8443],
    ] as const) {
      const f = fakeRequest();
      const r = await sendWebhook(
        new URL(u),
        '{"a":1}',
        { 'X-LexiSync-Event': 'publish' },
        {
          request: f.request,
          resolve: pub,
          allow: parsePrivateAllow(''),
        },
      );
      expect(r).toEqual({ ok: true, status: 200 });
      expect(f.connected).toEqual(['93.184.216.34']);
      expect(f.seen[0]).toMatchObject({ method: 'POST', port, hostname: 'hooks.example.com' });
      expect(f.seen[0].headers).toMatchObject({
        'X-LexiSync-Event': 'publish',
        'Content-Type': 'application/json',
      });
    }
  });

  it('refuses a name that resolves to an internal address, in any answer of a split reply', async () => {
    for (const address of [
      '127.0.0.1',
      '10.0.0.5',
      '169.254.169.254',
      '::1',
      '::ffff:192.168.0.1',
      'fd00::1',
    ]) {
      for (const list of [
        [{ address, family: address.includes(':') ? 6 : 4 }],
        [
          { address: '93.184.216.34', family: 4 },
          { address, family: address.includes(':') ? 6 : 4 },
        ],
      ]) {
        const f = fakeRequest();
        const r = await sendWebhook(
          new URL('https://hooks.example.com/in'),
          '{}',
          {},
          {
            request: f.request,
            resolve: async () => list,
            allow: parsePrivateAllow(''),
          },
        );
        expect(r, address).toEqual({ ok: false, error: 'blocked_address' });
        expect(f.connected).toEqual([]);
      }
    }
  });

  it('resolves at send time, every time: a name that rebinds to an internal address is refused', async () => {
    let answers = [{ address: '93.184.216.34', family: 4 }];
    const resolve = vi.fn(async () => answers);
    const run = () => {
      const f = fakeRequest();
      return sendWebhook(
        new URL('https://rebind.example.com/in'),
        '{}',
        {},
        {
          request: f.request,
          resolve,
          allow: parsePrivateAllow(''),
        },
      ).then((r) => ({ r, f }));
    };
    const first = await run();
    expect(first.r.ok).toBe(true);
    answers = [{ address: '127.0.0.1', family: 4 }];
    const second = await run();
    expect(second.r).toEqual({ ok: false, error: 'blocked_address' });
    expect(second.f.connected).toEqual([]);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('checks IP literals too, without a lookup', async () => {
    for (const u of [
      'http://127.0.0.1/in',
      'http://127.0.0.1:3000/in',
      'https://10.0.0.1/in',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/in',
      'http://[::ffff:7f00:1]/in',
      'http://[fd00:ec2::254]/in',
      'http://2130706433/in', // decimal form of 127.0.0.1
      'http://0x7f.1/in',
      'http://0/in',
    ]) {
      const f = fakeRequest();
      const r = await sendWebhook(
        new URL(u),
        '{}',
        {},
        { request: f.request, allow: parsePrivateAllow('') },
      );
      expect(r, u).toEqual({ ok: false, error: 'blocked_address' });
      expect(f.request).not.toHaveBeenCalled();
    }
    const f = fakeRequest();
    const ok = await sendWebhook(
      new URL('http://93.184.216.34:8080/in'),
      '{}',
      {},
      {
        request: f.request,
        allow: parsePrivateAllow(''),
      },
    );
    expect(ok.ok).toBe(true);
  });

  it('refuses other protocols and URLs with credentials, and an oversized body, without connecting', async () => {
    const f = fakeRequest();
    const deps = { request: f.request, resolve: pub, allow: parsePrivateAllow('') };
    expect(await sendWebhook(new URL('ftp://hooks.example.com/in'), '{}', {}, deps)).toEqual({
      ok: false,
      error: 'blocked_address',
    });
    expect(await sendWebhook(new URL('file:///etc/passwd'), '{}', {}, deps)).toEqual({
      ok: false,
      error: 'blocked_address',
    });
    expect(await sendWebhook(new URL('https://u:p@hooks.example.com/in'), '{}', {}, deps)).toEqual({
      ok: false,
      error: 'invalid_url',
    });
    expect(
      await sendWebhook(
        new URL('https://hooks.example.com/in'),
        'x'.repeat(MAX_PROJECT_WEBHOOK_BYTES + 1),
        {},
        deps,
      ),
    ).toEqual({ ok: false, error: 'too_large' });
    expect(f.request).not.toHaveBeenCalled();
  });

  it('never follows a redirect: 3xx is a failure with the status', async () => {
    for (const status of [301, 302, 307, 308]) {
      const f = fakeRequest(status);
      const r = await sendWebhook(
        new URL('https://hooks.example.com/in'),
        '{}',
        {},
        {
          request: f.request,
          resolve: pub,
          allow: parsePrivateAllow(''),
        },
      );
      expect(r).toEqual({ ok: false, error: 'redirect', status });
      expect(f.request).toHaveBeenCalledTimes(1);
    }
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const req: any = new EventEmitter();
      req.destroy = vi.fn();
      req.end = vi.fn();
      const p = sendWebhook(
        new URL('https://hooks.example.com/in'),
        '{}',
        {},
        {
          request: (() => req) as any,
          resolve: pub,
          allow: parsePrivateAllow(''),
        },
      );
      await vi.advanceTimersByTimeAsync(10_001);
      expect(await p).toEqual({ ok: false, error: 'timeout' });
      expect(req.destroy).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a refused lookup as blocked_address and any other failure as network, without the URL', async () => {
    const req: any = new EventEmitter();
    req.destroy = vi.fn();
    req.end = () => req.emit('error', Object.assign(new Error('x'), { code: BLOCKED }));
    const blocked = await sendWebhook(
      new URL('https://hooks.example.com/in'),
      '{}',
      {},
      {
        request: (() => req) as any,
        allow: parsePrivateAllow(''),
      },
    );
    expect(blocked).toEqual({ ok: false, error: 'blocked_address' });
    const req2: any = new EventEmitter();
    req2.destroy = vi.fn();
    req2.end = () =>
      req2.emit(
        'error',
        Object.assign(new Error('connect ECONNREFUSED secret.example.com/hook'), {
          code: 'ECONNREFUSED',
        }),
      );
    const net = await sendWebhook(
      new URL('https://secret.example.com/hook'),
      '{}',
      {},
      {
        request: (() => req2) as any,
        allow: parsePrivateAllow(''),
      },
    );
    expect(net).toEqual({ ok: false, error: 'network' });
    expect(JSON.stringify(net)).not.toContain('secret.example.com');
  });

  describe('with a real local server (no mocks)', () => {
    let server: Server | undefined;
    let hits = 0;
    afterEach(async () => {
      await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
      server = undefined;
      hits = 0;
    });
    const listen = async (status: number, location?: string) => {
      server = createServer((req, res) => {
        hits += 1;
        req.resume();
        res.writeHead(status, location ? { Location: location } : {});
        res.end();
      });
      await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
      return (server.address() as AddressInfo).port;
    };

    it('blocks loopback by default, by literal and by name, and never reaches the server', async () => {
      const port = await listen(200);
      for (const host of ['127.0.0.1', 'localhost']) {
        const r = await sendWebhook(
          new URL(`http://${host}:${port}/in`),
          '{}',
          {},
          { allow: parsePrivateAllow('') },
        );
        expect(r, host).toEqual({ ok: false, error: 'blocked_address' });
      }
      expect(hits).toBe(0);
    });

    it('delivers when the operator allows the CIDR or the name', async () => {
      const port = await listen(204);
      const local: Resolver = async () => [{ address: '127.0.0.1', family: 4 }];
      for (const [env, host] of [
        ['127.0.0.0/8', '127.0.0.1'],
        ['127.0.0.1', '127.0.0.1'],
        ['localhost', 'localhost'],
      ]) {
        vi.stubEnv(ALLOW_PRIVATE_ENV, env);
        const r = await sendWebhook(
          new URL(`http://${host}:${port}/in`),
          '{"ok":true}',
          {},
          { resolve: local },
        );
        expect(r, env).toEqual({ ok: true, status: 204 });
      }
      expect(hits).toBe(3);
    });

    it('does not follow a redirect to an internal target, even when the first hop is allowed', async () => {
      const port = await listen(302, 'http://169.254.169.254/latest/meta-data');
      vi.stubEnv(ALLOW_PRIVATE_ENV, '127.0.0.0/8');
      const r = await sendWebhook(new URL(`http://127.0.0.1:${port}/in`), '{}', {});
      expect(r).toEqual({ ok: false, error: 'redirect', status: 302 });
      expect(hits).toBe(1);
    });
  });
});

describe('NOTIFICATION_TEAMS_EXTRA_HOSTS', () => {
  const url = 'https://teams-hook.corp.example/webhook/abc';

  it('parses plain DNS names and wildcards, and ignores everything else', () => {
    expect(
      parseHostPatterns(
        ' Hooks.Corp.Example, *.corp.example., 10.0.0.1, [::1], localhost, *.com, https://a.example, a.example:443, *.',
      ),
    ).toEqual(['hooks.corp.example', '*.corp.example']);
    expect(parseHostPatterns(undefined)).toEqual([]);
  });

  it('is refused by default and accepted for Teams only when the host is listed', () => {
    expect(checkWebhookUrl(url, 'teams')).toEqual({ ok: false, error: 'host_not_allowed' });
    vi.stubEnv(TEAMS_EXTRA_HOSTS_ENV, '*.corp.example');
    expect(checkWebhookUrl(url, 'teams').ok).toBe(true);
    expect(checkWebhookUrl(url, 'slack')).toEqual({ ok: false, error: 'host_not_allowed' });
    expect(checkWebhookUrl('https://corp.example/webhook/abc', 'teams')).toEqual({
      ok: false,
      error: 'host_not_allowed',
    });
  });

  it('keeps the other rules: https only, no IP literals, no port', () => {
    vi.stubEnv(TEAMS_EXTRA_HOSTS_ENV, '*.corp.example,10.0.0.1');
    expect(checkWebhookUrl('http://x.corp.example/webhook/a', 'teams')).toEqual({
      ok: false,
      error: 'not_https',
    });
    expect(checkWebhookUrl('https://10.0.0.1/webhook/a', 'teams')).toEqual({
      ok: false,
      error: 'host_not_allowed',
    });
    expect(checkWebhookUrl('https://x.corp.example:8443/webhook/a', 'teams')).toEqual({
      ok: false,
      error: 'invalid_url',
    });
  });
});

describe('checkProjectWebhookUrl (create-time validation)', () => {
  const code = (raw: unknown, allow?: string) => {
    const r = checkProjectWebhookUrl(raw, parsePrivateAllow(allow));
    return r.ok ? 'ok' : r.code;
  };

  it('accepts http(s) URLs with a public IP literal or any host name, on any port', () => {
    for (const u of [
      'https://example.com/hook',
      'http://example.com:8080/hook?x=1',
      'https://8.8.8.8/hook',
      'http://[2606:4700::1111]/hook',
      'https://internal.example', // a name is not resolved at create time
      '  https://example.com/hook  ',
    ]) {
      expect(code(u), u).toBe('ok');
    }
  });

  it('refuses values that are not a URL', () => {
    for (const u of ['', '   ', 'not a url', 'http://', 42, undefined, null, {}]) {
      expect(code(u), String(u)).toBe('invalid_url');
    }
    expect(code('https://example.com/' + 'a'.repeat(MAX_URL_LENGTH))).toBe('invalid_url');
  });

  it('refuses protocols other than http and https', () => {
    for (const u of [
      'ftp://example.com/x',
      'file:///etc/passwd',
      'gopher://example.com/',
      'javascript:alert(1)',
      'httpfoo://example.com',
    ]) {
      expect(code(u), u).toBe('not_http');
    }
  });

  it('refuses credentials in the URL', () => {
    expect(code('https://user:pw@example.com/hook')).toBe('credentials');
    expect(code('https://user@example.com/hook')).toBe('credentials');
    expect(code('http://admin:admin@8.8.8.8/')).toBe('credentials');
  });

  it('refuses IP literals in blocked ranges, including decimal, hex, octal, short and mapped forms', () => {
    for (const u of [
      'http://127.0.0.1/hook',
      'http://2130706433/hook',
      'http://0x7f000001/hook',
      'http://0177.0.0.1/hook',
      'http://127.1/hook',
      'http://0/hook',
      'http://10.0.0.1/',
      'http://172.16.5.5/',
      'http://192.168.1.1/',
      'http://100.64.0.1/',
      'http://169.254.169.254/latest/meta-data',
      'http://2852039166/latest/meta-data', // 169.254.169.254 in decimal
      'http://168.63.129.16/',
      'http://[::1]/',
      'http://[::]/',
      'http://[fd00::1]/',
      'http://[fe80::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:7f00:1]/',
      'http://[::ffff:169.254.169.254]/',
      'http://[64:ff9b::a00:1]/',
      'http://[2002:7f00:1::]/',
    ]) {
      expect(code(u), u).toBe('blocked_address');
    }
  });

  it('honours WEBHOOK_ALLOW_PRIVATE_HOSTS addresses and CIDRs, also for mapped forms', () => {
    expect(code('http://10.1.2.3/hook', '10.0.0.0/8')).toBe('ok');
    expect(code('http://192.168.1.1/hook', '10.0.0.0/8')).toBe('blocked_address');
    expect(code('http://127.0.0.1/hook', '127.0.0.1')).toBe('ok');
    expect(code('http://2130706433/hook', '127.0.0.0/8')).toBe('ok');
    expect(code('http://[::ffff:10.0.0.1]/hook', '10.0.0.0/8')).toBe('ok');
    expect(code('http://[fd00::1]/hook', 'fd00::/8')).toBe('ok');
    expect(code('http://169.254.169.254/', '169.254.169.254/32')).toBe('ok');
    // A host name entry does not allow an IP literal.
    expect(code('http://10.0.0.1/', 'internal.example,*.corp.example')).toBe('blocked_address');
  });

  it('reads the allowlist from the environment by default', () => {
    vi.stubEnv(ALLOW_PRIVATE_ENV, '10.0.0.0/8');
    expect(checkProjectWebhookUrl('http://10.0.0.1/')).toEqual({ ok: true });
    vi.stubEnv(ALLOW_PRIVATE_ENV, '');
    const r = checkProjectWebhookUrl('http://10.0.0.1/');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('blocked_address');
      expect(r.message).toContain('WEBHOOK_ALLOW_PRIVATE_HOSTS');
    }
  });
});
