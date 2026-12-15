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
 *
 * The same address guard (isBlockedAddress, guardedLookup) also protects the project webhooks
 * (lib/webhooks.ts) through sendWebhook below. Those may target any host, so there is no host
 * list; instead every resolved address must be public unless the operator opted in with
 * WEBHOOK_ALLOW_PRIVATE_HOSTS.
 */
import { lookup as dnsLookup } from 'dns/promises';
import { request as httpRequest } from 'http';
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

/** Env: extra Teams webhook hosts (comma-separated: `name.example.com` or `*.example.com`). */
export const TEAMS_EXTRA_HOSTS_ENV = 'NOTIFICATION_TEAMS_EXTRA_HOSTS';

function patternMatches(host: string, p: string): boolean {
  return p.startsWith('*.') ? host.length > p.length - 1 && host.endsWith(p.slice(1)) : host === p;
}

const HOST_LABELS = /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

/**
 * Host patterns from a comma-separated env value. Entries that are not a plain DNS name
 * (IP literals, single labels, URLs, ports, a wildcard on a bare TLD) are ignored.
 */
export function parseHostPatterns(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const p = part.trim().toLowerCase().replace(/\.$/, '');
    if (!p || isIP(p) || !HOST_LABELS.test(p)) continue;
    out.push(p);
  }
  return out;
}

function hostAllowed(host: string, type: TargetType): boolean {
  const extra = type === 'teams' ? parseHostPatterns(process.env[TEAMS_EXTRA_HOSTS_ENV]) : [];
  return [...HOSTS[type], ...extra].some((p) => patternMatches(host, p));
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
    (a === 168 && c === 63 && d === 129 && b[3] === 16) || // Azure wire server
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
export function guardedLookup(
  resolve: Resolver = defaultResolver,
  permit: (host: string, address: string) => boolean = (_host, address) =>
    !isBlockedAddress(address),
) {
  return (
    host: string,
    options: { all?: boolean },
    cb: (err: Error | null, address?: string | Resolved, family?: number) => void,
  ) => {
    resolve(host).then(
      (list) => {
        if (list.length === 0 || list.some((a) => !permit(host, a.address))) {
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
      error:
        | 'blocked_address'
        | 'too_large'
        | 'timeout'
        | 'redirect'
        | 'http_error'
        | 'network'
        | 'invalid_url';
      status?: number;
    };

export type SendDeps = {
  request?: typeof httpsRequest;
  resolve?: Resolver;
  timeoutMs?: number;
  maxBodyBytes?: number;
};

type PostConfig = {
  /** Protocols the caller accepts. */
  protocols: readonly ('http:' | 'https:')[];
  /** IP literals in the URL: refused, or checked against the same address rules. */
  ipLiterals: 'refuse' | 'check';
  /** Only the default port of the protocol, or any port. */
  anyPort: boolean;
  headers: Record<string, string>;
  permit: (host: string, address: string) => boolean;
  deps: SendDeps;
};

/** The one place that opens a connection: guarded lookup, no redirects, timeout, size cap. */
function post(url: URL, body: string, cfg: PostConfig): Promise<SendResult> {
  const maxBytes = cfg.deps.maxBodyBytes ?? MAX_BODY_BYTES;
  const bytes = Buffer.byteLength(body);
  if (bytes > maxBytes) return Promise.resolve({ ok: false, error: 'too_large' });
  const protocol = url.protocol as 'http:' | 'https:';
  if (!cfg.protocols.includes(protocol)) {
    return Promise.resolve({ ok: false, error: 'blocked_address' });
  }
  const literal = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  const isLiteral = isIP(literal) !== 0;
  if (isLiteral && cfg.ipLiterals === 'refuse') {
    return Promise.resolve({ ok: false, error: 'blocked_address' });
  }
  if (url.username || url.password || (url.port && !cfg.anyPort)) {
    return Promise.resolve({ ok: false, error: 'invalid_url' });
  }
  const host = literal.toLowerCase().replace(/\.$/, '');
  // A literal is connected to directly (Node does not look it up), so check it here.
  if (isLiteral && !cfg.permit(host, literal)) {
    return Promise.resolve({ ok: false, error: 'blocked_address' });
  }
  const defaultPort = protocol === 'https:' ? 443 : 80;
  const send = cfg.deps.request ?? (protocol === 'https:' ? httpsRequest : httpRequest);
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
      const req = send(
        {
          hostname: literal,
          port: url.port ? Number(url.port) : defaultPort,
          path: url.pathname + url.search,
          method: 'POST',
          agent: false,
          headers: { ...cfg.headers, 'Content-Type': 'application/json', 'Content-Length': bytes },
          lookup: guardedLookup(cfg.deps.resolve, cfg.permit) as never,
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
      }, cfg.deps.timeoutMs ?? SEND_TIMEOUT_MS);
      req.on('error', (e: NodeJS.ErrnoException) =>
        finish({ ok: false, error: e.code === BLOCKED ? 'blocked_address' : 'network' }),
      );
      req.end(body);
    } catch {
      finish({ ok: false, error: 'network' });
    }
  });
}

const publicOnly = (_host: string, address: string) => !isBlockedAddress(address);

/** POST a JSON body to a webhook URL that passed checkWebhookUrl. Never throws, never leaks the URL. */
export function sendJson(url: URL, body: string, deps: SendDeps = {}): Promise<SendResult> {
  return post(url, body, {
    protocols: ['https:'],
    ipLiterals: 'refuse',
    anyPort: false,
    headers: {},
    permit: publicOnly,
    deps,
  });
}

// ── Project webhooks: any host, but never an internal address ─────────────────────────────

/** Env: hostnames and/or CIDRs that project webhooks may reach although they are internal. */
export const ALLOW_PRIVATE_ENV = 'WEBHOOK_ALLOW_PRIVATE_HOSTS';
export const MAX_PROJECT_WEBHOOK_BYTES = 262_144;
export const PROJECT_WEBHOOK_TIMEOUT_MS = 10_000;

type Cidr = { bytes: number[]; bits: number };
export type PrivateAllow = { hosts: string[]; cidrs: Cidr[] };

// Cloud metadata services: reachable only through an explicit CIDR, never through a host name entry.
const METADATA = [
  '169.254.169.254',
  '169.254.170.2',
  '168.63.129.16',
  '100.100.100.200',
  '192.0.0.192',
];

/** IPv4 as 4 bytes (IPv4-mapped IPv6 included), IPv6 as 16 bytes, anything else as no bytes. */
function addressBytes(ip: string): number[] {
  const kind = isIP(ip);
  if (kind === 4) return parseIPv4(ip);
  if (kind !== 6) return [];
  const b = parseIPv6(ip);
  return b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff ? b.slice(12) : b;
}

function parseCidr(text: string): Cidr | null {
  const parts = text.split('/');
  const bytes = addressBytes(parts[0]);
  if (parts.length !== 2 || !bytes.length || !/^\d{1,3}$/.test(parts[1])) return null;
  const ip = parts[0];
  let bits = Number(parts[1]);
  // A mapped IPv6 prefix such as ::ffff:10.0.0.0/104 is the IPv4 prefix 10.0.0.0/8.
  if (bytes.length === 4 && isIP(ip) === 6) bits -= 96;
  if (bits < 0 || bits > bytes.length * 8) return null;
  return { bytes, bits };
}

function inCidr(bytes: number[], c: Cidr): boolean {
  if (bytes.length !== c.bytes.length) return false;
  for (let i = 0; i < c.bits; i += 1) {
    const mask = 0x80 >> (i % 8);
    if ((bytes[i >> 3] & mask) !== (c.bytes[i >> 3] & mask)) return false;
  }
  return true;
}

const METADATA_V6 = parseCidr('fd00:ec2::254/128') as Cidr;

const allowCache = new Map<string, PrivateAllow>();

/**
 * Parse WEBHOOK_ALLOW_PRIVATE_HOSTS: comma-separated host names (`db.internal`, `*.corp.example`),
 * IP addresses and CIDR ranges (`10.0.0.0/8`, `fd00::/8`). Invalid entries are ignored.
 */
export function parsePrivateAllow(raw: string | undefined): PrivateAllow {
  const key = raw ?? '';
  const hit = allowCache.get(key);
  if (hit) return hit;
  const out: PrivateAllow = { hosts: [], cidrs: [] };
  for (const part of key.split(',')) {
    const p = part
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, '');
    if (!p) continue;
    if (p.includes('/')) {
      const c = parseCidr(p);
      if (c) out.cidrs.push(c);
    } else if (isIP(p)) {
      const bytes = addressBytes(p);
      out.cidrs.push({ bytes, bits: bytes.length * 8 });
    } else if (
      /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.?$/.test(p)
    ) {
      out.hosts.push(p.replace(/\.$/, ''));
    }
  }
  if (allowCache.size > 8) allowCache.clear();
  allowCache.set(key, out);
  return out;
}

function isMetadata(address: string): boolean {
  const bytes = addressBytes(address);
  return bytes.length === 4 ? METADATA.includes(bytes.join('.')) : inCidr(bytes, METADATA_V6);
}

/** May a webhook to `host` connect to `address`? Public addresses always; internal ones only when opted in. */
export function isAddressPermitted(host: string, address: string, allow: PrivateAllow): boolean {
  if (!isBlockedAddress(address)) return true;
  const bytes = addressBytes(address);
  if (allow.cidrs.some((c) => inCidr(bytes, c))) return true;
  const name = host.toLowerCase().replace(/\.$/, '');
  return !isMetadata(address) && allow.hosts.some((p) => patternMatches(name, p));
}

export type WebhookSendDeps = SendDeps & { allow?: PrivateAllow };

/**
 * POST a JSON body to a project webhook URL (http or https, any host and port). The host is
 * resolved at send time, every address must be public (or allowed by WEBHOOK_ALLOW_PRIVATE_HOSTS),
 * and the connection goes to the address that was checked. Redirects are failures. Never throws,
 * never leaks the URL.
 */
export function sendWebhook(
  url: URL,
  body: string,
  headers: Record<string, string>,
  deps: WebhookSendDeps = {},
): Promise<SendResult> {
  const allow = deps.allow ?? parsePrivateAllow(process.env[ALLOW_PRIVATE_ENV]);
  return post(url, body, {
    protocols: ['https:', 'http:'],
    ipLiterals: 'check',
    anyPort: true,
    headers,
    permit: (host, address) => isAddressPermitted(host, address, allow),
    deps: {
      ...deps,
      maxBodyBytes: deps.maxBodyBytes ?? MAX_PROJECT_WEBHOOK_BYTES,
      timeoutMs: deps.timeoutMs ?? PROJECT_WEBHOOK_TIMEOUT_MS,
    },
  });
}

/** Codes for a project webhook URL refused when it is created (or updated). */
export type ProjectWebhookUrlError = 'invalid_url' | 'not_http' | 'credentials' | 'blocked_address';

export type ProjectWebhookUrlCheck =
  { ok: true } | { ok: false; code: ProjectWebhookUrlError; message: string };

/** English messages (the API source). The dashboard shows the Dutch or English copy for the code. */
export const PROJECT_WEBHOOK_URL_MESSAGES: Record<ProjectWebhookUrlError, string> = {
  invalid_url: 'url must be a valid URL',
  not_http: 'url must be http(s)',
  credentials: 'url must not contain a username or password',
  blocked_address:
    'url points to a private or internal address, which is not allowed. The operator can allow it with WEBHOOK_ALLOW_PRIVATE_HOSTS.',
};

/**
 * Check a project webhook URL when it is created. Pure and without a lookup: only http(s), no
 * credentials, and an IP literal (also in decimal, hex, octal or IPv4-mapped form, which the URL
 * parser normalizes) must pass the same address rules as at send time, including
 * WEBHOOK_ALLOW_PRIVATE_HOSTS. A host name is not resolved here; send time stays the real guard.
 */
export function checkProjectWebhookUrl(
  raw: unknown,
  allow: PrivateAllow = parsePrivateAllow(process.env[ALLOW_PRIVATE_ENV]),
): ProjectWebhookUrlCheck {
  const fail = (code: ProjectWebhookUrlError): ProjectWebhookUrlCheck => ({
    ok: false,
    code,
    message: PROJECT_WEBHOOK_URL_MESSAGES[code],
  });
  if (typeof raw !== 'string') return fail('invalid_url');
  const text = raw.trim();
  if (!text || text.length > MAX_URL_LENGTH) return fail('invalid_url');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return fail('invalid_url');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail('not_http');
  if (url.username || url.password) return fail('credentials');
  const literal = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  if (isIP(literal) !== 0 && !isAddressPermitted(literal, literal, allow)) {
    return fail('blocked_address');
  }
  return { ok: true };
}
