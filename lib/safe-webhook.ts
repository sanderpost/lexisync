/**
 * SSRF guard for outgoing notification webhooks (P2-07 part 5).
 *
 * A webhook URL comes from an organization admin, so it is untrusted input: it may point at the
 * server's own network. Rules:
 *  - https only, default port, no credentials, no IP literals;
 *  - the host must be one of the known Slack or Teams webhook hosts for the chosen type;
 *  - at send time the host name is resolved and every address must be public; the connection is
 *    made to exactly the address that was checked (no second lookup, so no DNS rebinding);
 *  - redirects are never followed (a 3xx is a failure);
 *  - a timeout, a limit on the request size, and the response body is never read;
 *  - errors are reported as short codes: they never contain the URL (it is a secret).
 */
import { lookup as dnsLookup } from 'dns/promises';
import { request as httpsRequest } from 'https';
import { isIP } from 'net';

export const TARGET_TYPES = ['slack', 'teams'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const MAX_URL_LENGTH = 2048;
export const MAX_BODY_BYTES = 30_000;
export const SEND_TIMEOUT_MS = 8_000;

const HOSTS: Record<TargetType, readonly string[]> = {
  slack: ['hooks.slack.com'],
  teams: [
    '*.webhook.office.com',
    'outlook.office.com',
    '*.logic.azure.com',
    '*.environment.api.powerplatform.com',
  ],
};

function hostAllowed(host: string, type: TargetType): boolean {
  return HOSTS[type].some((p) =>
    p.startsWith('*.') ? host.length > p.length - 1 && host.endsWith(p.slice(1)) : host === p,
  );
}

export type UrlCheck =
  | { ok: true; url: URL; host: string }
  | { ok: false; error: 'invalid_url' | 'not_https' | 'host_not_allowed' };

/** Is this a webhook URL we are willing to call for this target type? Pure: no network. */
export function checkWebhookUrl(raw: unknown, type: TargetType): UrlCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'invalid_url' };
  const text = raw.trim();
  if (!text || text.length > MAX_URL_LENGTH) return { ok: false, error: 'invalid_url' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, error: 'invalid_url' };
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'not_https' };
  if (url.username || url.password || url.port || url.hash || url.pathname.length < 2) {
    return { ok: false, error: 'invalid_url' };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (isIP(host) || host.startsWith('[')) return { ok: false, error: 'host_not_allowed' };
  if (!hostAllowed(host, type)) return { ok: false, error: 'host_not_allowed' };
  if (type === 'slack' && !url.pathname.startsWith('/services/')) {
    return { ok: false, error: 'invalid_url' };
  }
  if (host === 'outlook.office.com' && !url.pathname.startsWith('/webhook/')) {
    return { ok: false, error: 'host_not_allowed' };
  }
  return { ok: true, url, host };
}

// Both parsers only see text that net.isIP has already accepted.
function parseIPv4(ip: string): number[] {
  return ip.split('.').map(Number);
}

function parseIPv6(ip: string): number[] {
  let s = ip.toLowerCase().split('%')[0];
  const v4 = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const q = v4.slice(1).map(Number);
    s =
      s.slice(0, -v4[0].length) +
      ((q[0] << 8) | q[1]).toString(16) +
      ':' +
      ((q[2] << 8) | q[3]).toString(16);
  }
  const [headText, tailText] = s.split('::');
  const head = headText ? headText.split(':') : [];
  const tail = tailText ? tailText.split(':') : [];
  const groups = s.includes('::')
    ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail]
    : head;
  return groups.flatMap((g) => {
    const v = parseInt(g, 16);
    return [v >> 8, v & 255];
  });
}

function blockedV4(b: number[]): boolean {
  const [a, c, d] = b;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && c >= 64 && c <= 127) ||
    (a === 169 && c === 254) ||
    (a === 172 && c >= 16 && c <= 31) ||
    (a === 192 && c === 0 && d <= 2) ||
    (a === 192 && c === 88 && d === 99) ||
    (a === 192 && c === 168) ||
    (a === 198 && (c === 18 || c === 19)) ||
    (a === 198 && c === 51 && d === 100) ||
    (a === 203 && c === 0 && d === 113) ||
    a >= 224
  );
}

function blockedV6(b: number[]): boolean {
  const zeros = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  // ::, ::1, IPv4-compatible and IPv4-mapped (::ffff:a.b.c.d): judged by the IPv4 inside
  if (zeros(0, 10)) {
    if (b[10] === 0xff && b[11] === 0xff) return blockedV4(b.slice(12));
    return true;
  }
  // NAT64 64:ff9b::/96 carries an IPv4 address; 64:ff9b:1::/48 is local-use
  if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) {
    return zeros(4, 12) ? blockedV4(b.slice(12)) : true;
  }
  // 6to4 2002::/16 carries an IPv4 address
  if (b[0] === 0x20 && b[1] === 0x02) return blockedV4(b.slice(2, 6));
  // only global unicast 2000::/3 is allowed at all (so fc00::/7, fe80::/10, ff00::/8 ... are out)
  if ((b[0] & 0xe0) !== 0x20) return true;
  // Teredo 2001::/32 and documentation 2001:db8::/32
  if (b[0] === 0x20 && b[1] === 0x01) {
    if (b[2] === 0 && b[3] === 0) return true;
    if (b[2] === 0x0d && b[3] === 0xb8) return true;
  }
  return false;
}

/** True for every address that is not a public internet address (or is not an address at all). */
export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return blockedV4(parseIPv4(ip));
  if (kind === 6) return blockedV6(parseIPv6(ip));
  return true;
}

type Resolved = { address: string; family: number }[];
export type Resolver = (host: string) => Promise<Resolved>;

const defaultResolver: Resolver = (host) => dnsLookup(host, { all: true, verbatim: true });

/** The error code of a refused address; see sendJson. */
export const BLOCKED = 'LX_BLOCKED_ADDRESS';

/**
 * A lookup function for https.request: resolves the name, refuses the connection when any
 * address is not public, and hands back only the addresses that were checked.
 */
export function guardedLookup(resolve: Resolver = defaultResolver) {
  return (
    host: string,
    options: { all?: boolean },
    cb: (err: Error | null, address?: string | Resolved, family?: number) => void,
  ) => {
    resolve(host).then(
      (list) => {
        if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
          cb(Object.assign(new Error('blocked address'), { code: BLOCKED }));
        } else if (options && options.all) {
          cb(null, list);
        } else {
          cb(null, list[0].address, list[0].family);
        }
      },
      (e: unknown) => cb(e instanceof Error ? e : new Error('lookup failed')),
    );
  };
}

export type SendResult =
  | { ok: true; status: number }
  | {
      ok: false;
      error: 'blocked_address' | 'too_large' | 'timeout' | 'redirect' | 'http_error' | 'network';
      status?: number;
    };

export type SendDeps = {
  request?: typeof httpsRequest;
  resolve?: Resolver;
  timeoutMs?: number;
  maxBodyBytes?: number;
};

/** POST a JSON body to a webhook URL that passed checkWebhookUrl. Never throws, never leaks the URL. */
export function sendJson(url: URL, body: string, deps: SendDeps = {}): Promise<SendResult> {
  const maxBytes = deps.maxBodyBytes ?? MAX_BODY_BYTES;
  const bytes = Buffer.byteLength(body);
  if (bytes > maxBytes) return Promise.resolve({ ok: false, error: 'too_large' });
  const host = url.hostname;
  if (url.protocol !== 'https:' || isIP(host) || host.startsWith('[')) {
    return Promise.resolve({ ok: false, error: 'blocked_address' });
  }
  return new Promise<SendResult>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (r: SendResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    try {
      const req = (deps.request ?? httpsRequest)(
        {
          hostname: host,
          port: 443,
          path: url.pathname + url.search,
          method: 'POST',
          agent: false,
          headers: { 'Content-Type': 'application/json', 'Content-Length': bytes },
          lookup: guardedLookup(deps.resolve) as never,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          // The response body is never read.
          res.destroy();
          if (status >= 200 && status < 300) finish({ ok: true, status });
          else if (status >= 300 && status < 400) finish({ ok: false, error: 'redirect', status });
          else finish({ ok: false, error: 'http_error', status });
        },
      );
      timer = setTimeout(() => {
        req.destroy();
        finish({ ok: false, error: 'timeout' });
      }, deps.timeoutMs ?? SEND_TIMEOUT_MS);
      req.on('error', (e: NodeJS.ErrnoException) =>
        finish({ ok: false, error: e.code === BLOCKED ? 'blocked_address' : 'network' }),
      );
      req.end(body);
    } catch {
      finish({ ok: false, error: 'network' });
    }
  });
}
