import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(
  () => new Map<string, { key: string; value: unknown; updatedBy?: string }>(),
);
const prismaMock = vi.hoisted(() => ({
  platformSetting: {
    findUnique: vi.fn(
      async ({ where }: { where: { key: string } }) => store.get(where.key) ?? null,
    ),
    upsert: vi.fn(
      async ({
        where,
        create,
        update,
      }: {
        where: { key: string };
        create: { key: string; value: unknown; updatedBy?: string };
        update: { value: unknown; updatedBy?: string };
      }) => {
        const existing = store.get(where.key);
        const row = existing
          ? { key: where.key, value: update.value, updatedBy: update.updatedBy }
          : { key: create.key, value: create.value, updatedBy: create.updatedBy };
        store.set(where.key, row);
        return row;
      },
    ),
  },
}));
vi.mock('@/lib/prisma', () => ({ default: prismaMock }));

const sendMailMock = vi.hoisted(() => vi.fn(async () => ({})));
const createTransportMock = vi.hoisted(() => vi.fn(() => ({ sendMail: sendMailMock })));
vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock },
  createTransport: createTransportMock,
}));

const adminState = vi.hoisted(() => ({
  admin: { id: 'admin-1', email: 'admin@example.com' } as { id: string; email: string } | null,
}));
vi.mock('@/lib/platform-admin', () => ({
  requirePlatformAdmin: vi.fn(async () => adminState.admin),
}));

const auditMock = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@/lib/audit-log', () => ({ writeAuditLog: auditMock }));

import {
  SMTP_SETTING_KEY,
  getEffectiveSmtpConfig,
  getSmtpSettingsForAdmin,
  invalidateSmtpSettingsCache,
  saveSmtpSettings,
} from '@/lib/smtp-settings';
import { isSmtpConfiguredAsync, resetSmtpTransportCache, sendMail } from '@/lib/smtp';
import { GET as getAdminSmtp, PUT as putAdminSmtp } from '@/app/api/admin/smtp/route';
import { POST as postAdminSmtpTest } from '@/app/api/admin/smtp/test/route';

const envBak: Record<string, string | undefined> = {};
const ENV = ['SMTP_URL', 'SMTP_FROM', 'ENCRYPTION_KEY'];

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  resetSmtpTransportCache();
  invalidateSmtpSettingsCache();
  adminState.admin = { id: 'admin-1', email: 'admin@example.com' };
  for (const k of ENV) {
    envBak[k] = process.env[k];
    delete process.env[k];
  }
  process.env.ENCRYPTION_KEY = 'test-encryption-key-for-auth-01';
});

afterEach(() => {
  for (const k of ENV) {
    if (envBak[k] === undefined) delete process.env[k];
    else process.env[k] = envBak[k];
  }
});

describe('AUTH-01 DB-backed SMTP settings', () => {
  it('encrypts password at rest, never returns plaintext, and preserves password when left blank', async () => {
    const saved = await saveSmtpSettings(
      {
        enabled: true,
        host: 'smtp.example.com',
        port: 587,
        username: 'mailer',
        password: 'super-secret-smtp-password',
        from: 'LexiSync <noreply@example.com>',
        tlsMode: 'starttls',
      },
      'admin-1',
    );

    expect(saved.passwordUpdated).toBe(true);
    expect(saved.settings.hasPassword).toBe(true);
    expect(saved.settings.source).toBe('db');
    expect(JSON.stringify(saved.settings)).not.toContain('super-secret-smtp-password');

    // Stored JSON has encrypted ciphertext, never plaintext.
    const rawRow = store.get(SMTP_SETTING_KEY)?.value as Record<string, unknown>;
    expect(typeof rawRow.passwordEnc).toBe('string');
    expect(rawRow.passwordEnc).not.toBe('super-secret-smtp-password');
    expect(JSON.stringify(rawRow)).not.toContain('super-secret-smtp-password');

    // Saving again with blank password preserves the stored encrypted password.
    const updated = await saveSmtpSettings(
      {
        enabled: true,
        host: 'smtp2.example.com',
        port: 465,
        username: 'mailer',
        password: '',
        from: 'LexiSync <noreply@example.com>',
        tlsMode: 'tls',
      },
      'admin-1',
    );
    expect(updated.passwordUpdated).toBe(false);
    expect(updated.settings.hasPassword).toBe(true);

    const eff = await getEffectiveSmtpConfig({ fresh: true });
    expect(eff?.kind).toBe('db');
    if (eff?.kind === 'db') {
      expect(eff.password).toBe('super-secret-smtp-password');
      expect(eff.host).toBe('smtp2.example.com');
      expect(eff.tlsMode).toBe('tls');
    }

    // Clearing password removes it.
    const cleared = await saveSmtpSettings({ clearPassword: true }, 'admin-1');
    expect(cleared.settings.hasPassword).toBe(false);
  });

  it('uses DB config when enabled and falls back to SMTP_* env vars when disabled', async () => {
    process.env.SMTP_URL = 'smtp://env-relay:1025';
    process.env.SMTP_FROM = 'env@example.com';

    expect(await isSmtpConfiguredAsync()).toBe(true);
    expect((await getSmtpSettingsForAdmin()).source).toBe('env');

    await sendMail({ to: 'u@example.com', subject: 'hi', text: 'env body' });
    expect(createTransportMock).toHaveBeenCalledWith('smtp://env-relay:1025');

    // Enable DB config -> overrides env
    await saveSmtpSettings({
      enabled: true,
      host: 'mailpit',
      port: 1025,
      username: '',
      from: 'db@example.com',
      tlsMode: 'none',
    });
    resetSmtpTransportCache();

    expect((await getSmtpSettingsForAdmin()).source).toBe('db');
    await sendMail({ to: 'u@example.com', subject: 'hi', text: 'db body' });
    expect(createTransportMock).toHaveBeenLastCalledWith({
      host: 'mailpit',
      port: 1025,
      secure: false,
      requireTLS: false,
      ignoreTLS: true,
    });
    expect(sendMailMock).toHaveBeenLastCalledWith({
      from: 'db@example.com',
      to: 'u@example.com',
      subject: 'hi',
      text: 'db body',
    });

    // DB config with username/password passes auth credentials to nodemailer
    await saveSmtpSettings({
      enabled: true,
      host: 'smtp.example.com',
      port: 587,
      username: 'mailer',
      password: 'secret',
      from: 'db@example.com',
      tlsMode: 'starttls',
    });
    resetSmtpTransportCache();
    await sendMail({ to: 'u@example.com', subject: 'auth', text: 'body' });
    expect(createTransportMock).toHaveBeenLastCalledWith({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      requireTLS: true,
      ignoreTLS: false,
      auth: { user: 'mailer', pass: 'secret' },
    });

    // Disable DB config -> falls back to env again
    await saveSmtpSettings({ enabled: false });
    expect((await getSmtpSettingsForAdmin()).source).toBe('env');
  });

  it('validates port, host, and from address', async () => {
    await expect(saveSmtpSettings({ port: 0 })).rejects.toThrow('invalid_port');
    await expect(saveSmtpSettings({ port: 70000 })).rejects.toThrow('invalid_port');
    await expect(saveSmtpSettings({ enabled: true, host: '', from: 'a@b.com' })).rejects.toThrow(
      'invalid_host',
    );
    await expect(
      saveSmtpSettings({ enabled: true, host: 'smtp.example.com', from: 'not-an-email' }),
    ).rejects.toThrow('invalid_from');
  });

  it('admin routes require platform admin and support GET, PUT, and POST test email', async () => {
    adminState.admin = null;
    expect((await getAdminSmtp()).status).toBe(403);
    expect(
      (
        await putAdminSmtp(
          new Request('http://localhost/api/admin/smtp', {
            method: 'PUT',
            body: JSON.stringify({ enabled: false }),
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await postAdminSmtpTest(
          new Request('http://localhost/api/admin/smtp/test', {
            method: 'POST',
            body: JSON.stringify({}),
          }),
        )
      ).status,
    ).toBe(403);

    adminState.admin = { id: 'admin-1', email: 'admin@example.com' };
    const putRes = await putAdminSmtp(
      new Request('http://localhost/api/admin/smtp', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          host: 'mailpit',
          port: 1025,
          from: 'noreply@example.com',
          tlsMode: 'none',
          password: 'pw',
        }),
      }),
    );
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { settings: { hasPassword: boolean } };
    expect(putBody.settings.hasPassword).toBe(true);
    expect(auditMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.smtp.update' }),
    );

    const testRes = await postAdminSmtpTest(
      new Request('http://localhost/api/admin/smtp/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: 'qa@example.com' }),
      }),
    );
    expect(testRes.status).toBe(200);
    expect(await testRes.json()).toEqual({ ok: true, to: 'qa@example.com' });
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'qa@example.com', from: 'noreply@example.com' }),
    );
    expect(auditMock).toHaveBeenCalledWith(expect.objectContaining({ action: 'admin.smtp.test' }));
  });
});
