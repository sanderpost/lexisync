import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, role, orgId, adminUser, audit } = vi.hoisted(() => ({
  rows: new Map<string, unknown>(),
  role: { current: 'owner' },
  orgId: { current: 'o1' as string | undefined },
  adminUser: {
    current: { id: 'u1', email: 'owner@example.com' } as { id: string; email: string } | null,
  },
  audit: vi.fn(async (_input: unknown) => undefined),
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    platformSetting: {
      findUnique: async ({ where }: { where: { key: string } }) =>
        rows.has(where.key) ? { value: rows.get(where.key) } : null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { key: string };
        create: { value: unknown };
        update: { value: unknown };
      }) => {
        const value = rows.has(where.key) ? update.value : create.value;
        rows.set(where.key, value);
        return { value };
      },
    },
    membership: {
      findUnique: async () => ({ role: role.current, languages: [] }),
    },
  },
}));
vi.mock('@/lib/platform-admin', () => ({
  requirePlatformAdmin: async () => adminUser.current,
}));
vi.mock('@/lib/session', () => ({
  getSession: async () => ({ organizationId: orgId.current }),
}));
vi.mock('@/lib/audit-log', () => ({
  writeAuditLog: (input: unknown) => audit(input),
}));

import { decryptSecret } from '@/lib/secrets-crypto';
import { MT_SECRETS_KEY } from '@/lib/i18n-intelligence/mt-keys';
import { GET, PUT } from './route';

const DEEPL = 'deepl-admin-key-wxyz';
const GOOGLE = 'google-admin-key-mnop';

beforeEach(() => {
  rows.clear();
  role.current = 'owner';
  orgId.current = 'o1';
  adminUser.current = { id: 'u1', email: 'owner@example.com' };
  audit.mockClear();
});

function auditMeta(): { deepl: string; google: string } {
  const call = audit.mock.calls.at(-1)?.[0] as { meta: { deepl: string; google: string } };
  return call.meta;
}

function put(body: unknown) {
  return PUT(
    new Request('http://x/api/admin/mt-providers', {
      method: 'PUT',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

describe('MT provider keys', () => {
  it('lets an owner store keys encrypted and returns only the last 4 characters', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const res = await put({ deeplApiKey: DEEPL, googleApiKey: GOOGLE });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      canEdit: true,
      providers: {
        deepl: { configured: true, last4: 'wxyz' },
        google: { configured: true, last4: 'mnop' },
      },
    });
    expect(JSON.stringify(body)).not.toContain(DEEPL);
    expect(JSON.stringify(body)).not.toContain(GOOGLE);
    const stored = rows.get(MT_SECRETS_KEY) as {
      deepl: { apiKeyEnc: string };
      google: { apiKeyEnc: string };
    };
    expect(stored.deepl.apiKeyEnc).not.toContain(DEEPL);
    expect(decryptSecret(stored.deepl.apiKeyEnc)).toBe(DEEPL);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(DEEPL);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(GOOGLE);
    expect(auditMeta()).toEqual({ deepl: 'set', google: 'set' });
    expect(log).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    log.mockRestore();
    info.mockRestore();
  });

  it('lets an admin change a key and leaves the other one', async () => {
    await put({ deeplApiKey: DEEPL, googleApiKey: GOOGLE });
    role.current = 'admin';
    const res = await put({ deeplApiKey: 'replaced-deepl-value-1234' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.providers.deepl.last4).toBe('1234');
    expect(body.providers.google.last4).toBe('mnop');
    expect(JSON.stringify(body)).not.toContain('replaced-deepl-value-1234');
    expect(auditMeta()).toEqual({ deepl: 'set', google: 'unchanged' });
  });

  it('clears a key without returning it', async () => {
    await put({ deeplApiKey: DEEPL });
    const res = await put({ clearDeepl: true });
    const body = await res.json();
    expect(body.providers.deepl).toEqual({ configured: false, last4: '' });
    expect(JSON.stringify(body)).not.toContain(DEEPL);
    expect(auditMeta().deepl).toBe('cleared');
  });

  it('refuses a manager, a platform admin with no organization, and a non-admin', async () => {
    role.current = 'manager';
    expect((await put({ deeplApiKey: DEEPL })).status).toBe(403);
    expect(rows.size).toBe(0);
    const view = await GET();
    expect(view.status).toBe(200);
    expect(await view.json()).toEqual({
      canEdit: false,
      providers: {
        deepl: { configured: false, last4: '' },
        google: { configured: false, last4: '' },
      },
    });

    role.current = 'owner';
    orgId.current = undefined;
    expect((await put({ deeplApiKey: DEEPL })).status).toBe(403);
    expect((await GET()).status).toBe(200);
    expect((await GET()).status).toBe(200);

    adminUser.current = null;
    expect((await GET()).status).toBe(403);
    expect((await put({ deeplApiKey: DEEPL })).status).toBe(403);
    expect(JSON.stringify(rows)).not.toContain(DEEPL);
  });

  it('rejects invalid JSON and a non-string key without echoing it', async () => {
    expect((await put('not json')).status).toBe(400);
    const res = await put({ deeplApiKey: 42 });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid' });
    expect(rows.size).toBe(0);
  });

  it('still saves when the audit log throws', async () => {
    audit.mockRejectedValueOnce(new Error(`audit blew up ${DEEPL}`));
    const res = await put({ googleApiKey: GOOGLE });
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).not.toContain(GOOGLE);
    const stored = rows.get(MT_SECRETS_KEY) as { google: { apiKeyEnc: string } };
    expect(decryptSecret(stored.google.apiKeyEnc)).toBe(GOOGLE);
  });
});
