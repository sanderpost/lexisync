/**
 * P1-06: optional outbound mail. Enabled by SMTP_URL (smtp:// or smtps://,
 * optionally with user:password) and SMTP_FROM.
 */
import nodemailer, { type Transporter } from 'nodemailer';

export function isSmtpConfigured(): boolean {
  return Boolean((process.env.SMTP_URL || '').trim() && (process.env.SMTP_FROM || '').trim());
}

let cached: { url: string; transport: Transporter } | null = null;

function transport(url: string): Transporter {
  if (!cached || cached.url !== url) cached = { url, transport: nodemailer.createTransport(url) };
  return cached.transport;
}

export async function sendMail(opts: { to: string; subject: string; text: string }): Promise<void> {
  const url = (process.env.SMTP_URL || '').trim();
  const from = (process.env.SMTP_FROM || '').trim();
  if (!url || !from) throw new Error('smtp_not_configured');
  await transport(url).sendMail({ from, to: opts.to, subject: opts.subject, text: opts.text });
}
