import { randomBytes } from 'node:crypto';
import { expect, test, type APIRequestContext } from '../test';
import { OWNER } from '../fixtures';
import { signIn } from '../auth';

/**
 * SR-06: OTAP isolation between concurrent Source Releases (2.14.0 Prod vs 2.15.0 Test/Acc)
 * against the real server + Postgres.
 *
 * 1. Seed keys, register + publish 2.14.0.
 * 2. Register 2.15.0 (auto-freezes 2.14.0), push a new key and update an existing value
 *    with release "2.15.0".
 * 3. 2.15.0 preview shows the new key and updated value before publish.
 * 4. Publish 2.15.0: 2.15.0 has them, 2.14.0 (also after republish) has no leakage.
 * 5. Hotfix pin on frozen 2.14.0 + republish: 2.14.0 serves the hotfix, 2.15.0 untouched.
 * 6. Pushing with release "2.14.0" (frozen) returns 409.
 */

type Json = Record<string, any>;

test.describe('source releases OTAP isolation (SR-06)', () => {
  test('2.14.0 Prod and 2.15.0 Test/Acc stay isolated through preview, publish and hotfix pins', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(!OWNER.password, 'SEED_ADMIN_PASSWORD must be set');
    const id = testInfo.project.name + '-' + Date.now() + '-' + randomBytes(2).toString('hex');
    const suffix = id.replace(/[^a-z0-9]/gi, '_');
    const ns = 'common';

    await signIn(page, OWNER.email, OWNER.password);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));

    const created = await page.request.post('/api/org', {
      data: {
        name: 'E2E OTAP ' + id,
        baseLanguage: 'en',
        languages: [{ code: 'en', name: 'English' }],
      },
    });
    expect(created.ok(), await created.text()).toBe(true);
    const projectId = ((await created.json()) as { id: string }).id;

    const keyRes = await page.request.post('/api/org/keys', {
      data: {
        name: 'e2e-otap-' + suffix,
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

    async function cdn(version: string, preview = false): Promise<Record<string, string>> {
      const path = '/cdn/' + projectId + '/' + version + (preview ? '/preview' : '') + '/en/' + ns;
      // Cache-busting query: preview responses carry max-age=30.
      const res = await request.get(path + '?_=' + randomBytes(4).toString('hex'));
      expect(res.status(), path + ' -> ' + (await res.text())).toBe(200);
      return (await res.json()) as Record<string, string>;
    }

    async function publish(version: string) {
      const res = await call('post', base + '/versions', { version });
      expect(res.status, 'publish ' + version + ': ' + res.text).toBe(201);
    }

    const greeting = 'greeting.' + suffix;
    const farewell = 'farewell.' + suffix;
    const beta = 'beta.' + suffix;

    try {
      // ── 1. Seed keys, register + publish 2.14.0 (Prod)
      const seeded = await call('post', base + '/keys', {
        namespace: ns,
        keys: [
          { identifier: greeting, value: 'Hello 2.14' },
          { identifier: farewell, value: 'Bye 2.14' },
        ],
      });
      expect(seeded.status, seeded.text).toBe(201);

      const r214 = await call('post', base + '/releases', { name: '2.14.0' });
      expect(r214.status, r214.text).toBe(201);
      expect(r214.body.release.status).toBe('open');
      expect(r214.body.release.keyCount).toBe(2);

      await publish('2.14.0');
      expect(await cdn('2.14.0')).toEqual({ [greeting]: 'Hello 2.14', [farewell]: 'Bye 2.14' });

      // ── 2. Register 2.15.0 (default freezePrevious), push new key + update existing
      const r215 = await call('post', base + '/releases', { name: '2.15.0' });
      expect(r215.status, r215.text).toBe(201);
      expect(r215.body.release.status).toBe('open');
      expect(r215.body.frozenPrevious?.name).toBe('2.14.0');

      const list = await call('get', base + '/releases');
      expect(list.status, list.text).toBe(200);
      const status = Object.fromEntries(
        (list.body.releases as Array<{ name: string; status: string }>).map((r) => [
          r.name,
          r.status,
        ]),
      );
      expect(status).toEqual({ '2.14.0': 'frozen', '2.15.0': 'open' });

      const pushed = await call('post', base + '/keys', {
        namespace: ns,
        keys: [{ identifier: beta, value: 'Beta 2.15' }],
        release: '2.15.0',
      });
      expect(pushed.status, pushed.text).toBe(201);
      expect(pushed.body.release).toBe('2.15.0');

      const updated = await call('put', base + '/translations', {
        namespace: ns,
        languageCode: 'en',
        entries: { [greeting]: 'Hello 2.15' },
        release: '2.15.0',
      });
      expect(updated.status, updated.text).toBe(200);

      // ── 3. Preview of 2.15.0 before publish
      expect(await cdn('2.15.0', true)).toEqual({
        [greeting]: 'Hello 2.15',
        [farewell]: 'Bye 2.14',
        [beta]: 'Beta 2.15',
      });
      const previewLangs = await request.get('/cdn/' + projectId + '/2.15.0/preview/languages');
      expect(previewLangs.status()).toBe(200);
      // Not published yet.
      const unpublished = await request.get('/cdn/' + projectId + '/2.15.0/en/' + ns);
      expect(unpublished.status()).toBe(404);

      // ── 4. Publish 2.15.0; 2.14.0 must not leak
      await publish('2.15.0');
      const bundle215 = {
        [greeting]: 'Hello 2.15',
        [farewell]: 'Bye 2.14',
        [beta]: 'Beta 2.15',
      };
      expect(await cdn('2.15.0')).toEqual(bundle215);

      const bundle214 = { [greeting]: 'Hello 2.14', [farewell]: 'Bye 2.14' };
      expect(await cdn('2.14.0')).toEqual(bundle214);
      await publish('2.14.0');
      expect(await cdn('2.14.0')).toEqual(bundle214);

      // ── 5. Hotfix pin on frozen 2.14.0
      const pin = await call('put', base + '/releases/2.14.0/pins', {
        key: { namespace: ns, identifier: farewell },
        languageCode: 'en',
        value: 'Bye 2.14 hotfix',
      });
      expect(pin.status, pin.text).toBe(200);
      expect(pin.body.pin.value).toBe('Bye 2.14 hotfix');

      await publish('2.14.0');
      expect(await cdn('2.14.0')).toEqual({
        [greeting]: 'Hello 2.14',
        [farewell]: 'Bye 2.14 hotfix',
      });
      expect(await cdn('2.15.0')).toEqual(bundle215);

      // ── 6. Pushing to frozen 2.14.0 is rejected
      const frozenPush = await call('post', base + '/keys', {
        namespace: ns,
        keys: [{ identifier: 'late.' + suffix, value: 'Late' }],
        release: '2.14.0',
      });
      expect(frozenPush.status, frozenPush.text).toBe(409);
      expect(frozenPush.body.error?.code).toBe('release_not_open');
    } finally {
      await page.request.delete('/api/org/keys?id=' + encodeURIComponent(credentialId));
      await page.request.delete('/api/projects/' + projectId);
    }
  });
});
