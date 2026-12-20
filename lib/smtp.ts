/**
 * P1-06 / AUTH-01: outbound mail. Uses DB-backed Platform Admin SMTP settings
 * when enabled and configured, falling back to SMTP_URL + SMTP_FROM env vars.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import {
  getEffectiveSmtpConfig,
  invalidateSmtpSettingsCache,
  isEnvSmtpConfigured,
  type EffectiveSmtpConfig,
} from '@/lib/smtp-settings';

/** Synchronous env-only check (kept for backwards compatibility). */
export function isSmtpConfigured(): boolean {
  return isEnvSmtpConfigured();
}

/** Async check: true when either DB SMTP settings or env SMTP vars are configured. */
export async function isSmtpConfiguredAsync(): Promise<boolean> {
  return Boolean(await getEffectiveSmtpConfig());
}

let cached: { fingerprint: string; transport: Transporter } | null = null;

export function resetSmtpTransportCache(): void {
  cached = null;
  invalidateSmtpSettingsCache();
}

function buildTransport(cfg: EffectiveSmtpConfig): Transporter {
  if (cached && cached.fingerprint === cfg.fingerprint) {
    return cached.transport;
  }
  const transport =
    cfg.kind === 'env'
      ? nodemailer.createTransport(cfg.url)
      : nodemailer.createTransport({
          host: cfg.host,
          port: cfg.port,
          secure: cfg.tlsMode === 'tls',
          requireTLS: cfg.tlsMode === 'starttls',
          ignoreTLS: cfg.tlsMode === 'none',
          ...(cfg.username
            ? {
                auth: {
                  user: cfg.username,
                  pass: cfg.password,
                },
              }
            : {}),
        });
  cached = { fingerprint: cfg.fingerprint, transport };
  return transport;
}

export async function sendMail(opts: { to: string; subject: string; text: string }): Promise<void> {
  const cfg = await getEffectiveSmtpConfig();
  if (!cfg) throw new Error('smtp_not_configured');
  await buildTransport(cfg).sendMail({
    from: cfg.from,
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
  });
}
