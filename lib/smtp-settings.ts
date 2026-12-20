/**
 * AUTH-01: DB-backed Platform Admin SMTP settings, stored in PlatformSetting
 * under key 'smtp_config'. The SMTP password is encrypted at rest with
 * ENCRYPTION_KEY via lib/secrets-crypto and is never returned in plaintext.
 */
import prisma from '@/lib/prisma';
import { decryptSecret, encryptSecret } from '@/lib/secrets-crypto';

export const SMTP_SETTING_KEY = 'smtp_config';

export type SmtpTlsMode = 'none' | 'starttls' | 'tls';

export type StoredSmtpConfig = {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  passwordEnc: string | null;
  from: string;
  tlsMode: SmtpTlsMode;
};

export type SmtpSettingsForAdmin = {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  hasPassword: boolean;
  from: string;
  tlsMode: SmtpTlsMode;
  source: 'db' | 'env' | 'none';
  envConfigured: boolean;
};

export type EffectiveSmtpConfig =
  | {
      kind: 'db';
      host: string;
      port: number;
      username: string;
      password: string;
      from: string;
      tlsMode: SmtpTlsMode;
      fingerprint: string;
    }
  | {
      kind: 'env';
      url: string;
      from: string;
      fingerprint: string;
    };

export const DEFAULT_SMTP_CONFIG: StoredSmtpConfig = {
  enabled: false,
  host: '',
  port: 587,
  username: '',
  passwordEnc: null,
  from: '',
  tlsMode: 'starttls',
};

const CACHE_TTL_MS = 30_000;
let cached: { config: StoredSmtpConfig; expiresAt: number } | null = null;

export function invalidateSmtpSettingsCache(): void {
  cached = null;
}

export function isEnvSmtpConfigured(): boolean {
  return Boolean((process.env.SMTP_URL || '').trim() && (process.env.SMTP_FROM || '').trim());
}

export function parseTlsMode(value: unknown): SmtpTlsMode {
  if (value === 'none' || value === 'starttls' || value === 'tls') return value;
  return 'starttls';
}

export function parseStoredSmtpConfig(raw: unknown): StoredSmtpConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const portNum =
    typeof obj.port === 'number'
      ? obj.port
      : typeof obj.port === 'string'
        ? Number.parseInt(obj.port, 10)
        : DEFAULT_SMTP_CONFIG.port;
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 587;
  return {
    enabled: Boolean(obj.enabled),
    host: typeof obj.host === 'string' ? obj.host.trim() : '',
    port,
    username: typeof obj.username === 'string' ? obj.username.trim() : '',
    passwordEnc: typeof obj.passwordEnc === 'string' && obj.passwordEnc ? obj.passwordEnc : null,
    from: typeof obj.from === 'string' ? obj.from.trim() : '',
    tlsMode: parseTlsMode(obj.tlsMode),
  };
}

export async function getStoredSmtpConfig(opts?: { fresh?: boolean }): Promise<StoredSmtpConfig> {
  const now = Date.now();
  if (!opts?.fresh && cached && cached.expiresAt > now) {
    return cached.config;
  }
  try {
    const row = await prisma.platformSetting.findUnique({ where: { key: SMTP_SETTING_KEY } });
    const config = parseStoredSmtpConfig(row?.value);
    cached = { config, expiresAt: now + CACHE_TTL_MS };
    return config;
  } catch {
    return { ...DEFAULT_SMTP_CONFIG };
  }
}

export function isDbSmtpActive(cfg: StoredSmtpConfig): boolean {
  return Boolean(cfg.enabled && cfg.host.trim() && cfg.from.trim());
}

export async function getEffectiveSmtpConfig(opts?: {
  fresh?: boolean;
}): Promise<EffectiveSmtpConfig | null> {
  const stored = await getStoredSmtpConfig(opts);
  if (isDbSmtpActive(stored)) {
    let password = '';
    if (stored.passwordEnc) {
      try {
        password = decryptSecret(stored.passwordEnc);
      } catch (e) {
        console.error('[smtp] failed to decrypt stored SMTP password', e);
        password = '';
      }
    }
    const fingerprint = JSON.stringify([
      'db',
      stored.host,
      stored.port,
      stored.username,
      stored.passwordEnc || '',
      stored.from,
      stored.tlsMode,
    ]);
    return {
      kind: 'db',
      host: stored.host,
      port: stored.port,
      username: stored.username,
      password,
      from: stored.from,
      tlsMode: stored.tlsMode,
      fingerprint,
    };
  }
  const url = (process.env.SMTP_URL || '').trim();
  const from = (process.env.SMTP_FROM || '').trim();
  if (url && from) {
    return {
      kind: 'env',
      url,
      from,
      fingerprint: JSON.stringify(['env', url, from]),
    };
  }
  return null;
}

export async function getSmtpSettingsForAdmin(): Promise<SmtpSettingsForAdmin> {
  const stored = await getStoredSmtpConfig({ fresh: true });
  const envConfigured = isEnvSmtpConfigured();
  const source: 'db' | 'env' | 'none' = isDbSmtpActive(stored)
    ? 'db'
    : envConfigured
      ? 'env'
      : 'none';
  return {
    enabled: stored.enabled,
    host: stored.host,
    port: stored.port,
    username: stored.username,
    hasPassword: Boolean(stored.passwordEnc),
    from: stored.from,
    tlsMode: stored.tlsMode,
    source,
    envConfigured,
  };
}

export type SaveSmtpInput = {
  enabled?: boolean;
  host?: string;
  port?: number | string;
  username?: string;
  password?: string;
  clearPassword?: boolean;
  from?: string;
  tlsMode?: SmtpTlsMode;
};

export async function saveSmtpSettings(
  input: SaveSmtpInput,
  updatedBy?: string | null,
): Promise<{ settings: SmtpSettingsForAdmin; passwordUpdated: boolean }> {
  const current = await getStoredSmtpConfig({ fresh: true });
  const enabled = input.enabled !== undefined ? Boolean(input.enabled) : current.enabled;
  const host = input.host !== undefined ? String(input.host).trim() : current.host;
  const rawPort =
    input.port !== undefined
      ? typeof input.port === 'number'
        ? input.port
        : Number.parseInt(String(input.port), 10)
      : current.port;
  if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
    throw new Error('invalid_port');
  }
  const username = input.username !== undefined ? String(input.username).trim() : current.username;
  const from = input.from !== undefined ? String(input.from).trim() : current.from;
  const tlsMode = input.tlsMode !== undefined ? parseTlsMode(input.tlsMode) : current.tlsMode;

  if (enabled) {
    if (!host || /\s/.test(host)) throw new Error('invalid_host');
    if (!from || !from.includes('@') || from.length > 320) throw new Error('invalid_from');
  }

  let passwordEnc = current.passwordEnc;
  let passwordUpdated = false;
  if (input.clearPassword === true) {
    passwordEnc = null;
    passwordUpdated = true;
  } else if (typeof input.password === 'string' && input.password.length > 0) {
    passwordEnc = encryptSecret(input.password);
    passwordUpdated = true;
  }

  const next: StoredSmtpConfig = {
    enabled,
    host,
    port: rawPort,
    username,
    passwordEnc,
    from,
    tlsMode,
  };

  await prisma.platformSetting.upsert({
    where: { key: SMTP_SETTING_KEY },
    create: {
      key: SMTP_SETTING_KEY,
      value: next,
      updatedBy: updatedBy || undefined,
    },
    update: {
      value: next,
      updatedBy: updatedBy || undefined,
    },
  });

  invalidateSmtpSettingsCache();
  return { settings: await getSmtpSettingsForAdmin(), passwordUpdated };
}
