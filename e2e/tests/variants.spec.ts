import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';

/**
 * VAR-07: End-to-end Composable Content Variants flow against real server + Postgres.
 *
 * 1. Seed Base translations (keys A, B, C) and publish initial version 1.0.0.
 * 2. Create root variant ("tickets") + child variant ("acme", parent "tickets").
 * 3. Upsert active overrides on "tickets" (keys A & B) and on "acme" (key B only).
 * 4. Publish 1.0.0 (publishes Base + tickets + acme).
 * 5. Verify CDN /variants/tickets and /variants/acme exact child -> parent -> Base precedence.
 * 6. Verify unknown variant returns HTTP 404.
 */

type Json = Record<string, any>;

test.describe('content variants publish & CDN serving (VAR-07)', () => {
  test('serves 2-level child -> parent -> Base precedence and 404 for unknown variant', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    const id = testInfo.project.name + '-' + Date.now() + '-' + randomBytes(2).toString('hex');
    const suffix = id.replace(/[^a-z0-9]/gi, '_');
    const ns = 'common';
    const version = '1.0.0';

    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    const created = await page.request.post('/api/org', {
      data: {
        name: 'E2E Variants ' + id,
        baseLanguage: 'en',
        languages: [{ code: 'en', name: 'English' }],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const projectId = ((await created.json()) as { id: string }).id;

    const keyRes = await page.request.post('/api/org/keys', {
      data: {
        name: 'e2e-variants-' + suffix,
        scopes: ['read', 'source:write', 'translation:write', 'publish'],
      },
    });
    expect(keyRes.ok(), await keyRes.text()).toBe(true);
    const { id: credentialId, key: apiKey } = (await keyRes.json()) as { id: string; key: string };
    const headers = { authorization: 'Bearer ' + apiKey };

    const base = '/api/v1/projects/' + projectId;
    const api = request;

    async function call(
      method: 'get' | 'post' | 'put',
      url: string,
      data?: unknown,
    ): Promise<{ status: number; body: Json; text: string }> {
      const res = await (api as APIRequestContext)[method](url, {
        headers,
        ...(data === undefined ? {} : { data }),
      });
      const text = await res.text();
      let body: Json = {};
      try {
        body = JSON.parse(text) as Json;
      } catch {
        /* non-JSON error body */
      }
      return { status: res.status(), body, text };
    }

    const keyA = 'item.title.' + suffix;
    const keyB = 'item.create.' + suffix;
    const keyC = 'item.shared.' + suffix;

    try {
      // 1. Seed Base keys
      const seeded = await call('post', base + '/keys', {
        namespace: ns,
        keys: [
          { identifier: keyA, value: 'Open issues' },
          { identifier: keyB, value: 'Create issue' },
          { identifier: keyC, value: 'Save changes' },
        ],
      });
      expect(seeded.status, seeded.text).toBe(201);

      // 2. Create root variant (tickets) + child variant (acme -> tickets)
      const vTickets = await call('post', base + '/variants', {
        slug: 'tickets',
        name: 'Tickets',
      });
      expect(vTickets.status, vTickets.text).toBe(201);

      const vAcme = await call('post', base + '/variants', {
        slug: 'acme',
        name: 'Acme',
        parentSlug: 'tickets',
      });
      expect(vAcme.status, vAcme.text).toBe(201);

      // 3. Upsert active overrides on tickets (A, B) and acme (B only)
      for (const [slug, identifier, value] of [
        ['tickets', keyA, 'Open tickets'],
        ['tickets', keyB, 'Create ticket'],
        ['acme', keyB, 'Log Acme case'],
      ] as const) {
        const up = await call('put', base + '/variants/' + slug + '/overrides', {
          namespace: ns,
          identifier,
          languageCode: 'en',
          value,
          contentStatus: 'active',
        });
        expect([200, 201], slug + ' ' + identifier + ': ' + up.text).toContain(up.status);
      }

      // 4. Publish 1.0.0 (publishes Base + tickets + acme)
      const pub = await call('post', base + '/versions', { version });
      expect(pub.status, pub.text).toBe(201);

      // 5. Verify Base, tickets, and acme CDN bundles with exact child -> parent -> Base precedence
      const bust = () => '?_=' + randomBytes(4).toString('hex');

      const baseRes = await request.get('/cdn/' + projectId + '/' + version + '/en/' + ns + bust());
      expect(baseRes.status(), await baseRes.text()).toBe(200);
      expect(await baseRes.json()).toEqual({
        [keyA]: 'Open issues',
        [keyB]: 'Create issue',
        [keyC]: 'Save changes',
      });

      const ticketsRes = await request.get(
        '/cdn/' + projectId + '/' + version + '/variants/tickets/en/' + ns + bust(),
      );
      expect(ticketsRes.status(), await ticketsRes.text()).toBe(200);
      expect(await ticketsRes.json()).toEqual({
        [keyA]: 'Open tickets',
        [keyB]: 'Create ticket',
        [keyC]: 'Save changes',
      });

      const acmeRes = await request.get(
        '/cdn/' + projectId + '/' + version + '/variants/acme/en/' + ns + bust(),
      );
      expect(acmeRes.status(), await acmeRes.text()).toBe(200);
      expect(await acmeRes.json()).toEqual({
        [keyA]: 'Open tickets', // inherited from parent "tickets"
        [keyB]: 'Log Acme case', // overridden by child "acme"
        [keyC]: 'Save changes', // inherited from Base
      });

      // 6. Unknown variant returns HTTP 404
      const unknownRes = await request.get(
        '/cdn/' + projectId + '/' + version + '/variants/does-not-exist/en/' + ns + bust(),
      );
      expect(unknownRes.status()).toBe(404);
    } finally {
      await page.request.delete('/api/org/keys?id=' + encodeURIComponent(credentialId));
      await page.request.delete('/api/projects/' + projectId);
    }
  });
});
