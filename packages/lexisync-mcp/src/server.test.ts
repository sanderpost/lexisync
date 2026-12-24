import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLexiSyncMcpServer, type LexiSyncMcpContext } from './server';

/** SR-06: MCP source release tools and the optional `release` on set_translation. */

const open: Array<{ close: () => Promise<void> }> = [];

async function connect(ctx: Partial<LexiSyncMcpContext>) {
  const server = createLexiSyncMcpServer({ orgId: 'org_1', scopes: ['mcp'], ...ctx });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  open.push(client);
  return client;
}

type ToolResult = { content: Array<{ type: string; text: string }>; isError?: boolean };

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as ToolResult;
  return { ...res, json: JSON.parse(res.content[0].text) as any };
}

afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

describe('release tools (SR-06)', () => {
  it('registers release tools only when the host provides them', async () => {
    const none = await connect({});
    const names = (await none.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('create_release');
    expect(names).not.toContain('list_releases');
    expect(names).not.toContain('freeze_release');

    const all = await connect({
      createRelease: async () => ({}),
      listReleases: async () => ({}),
      freezeRelease: async () => ({}),
    });
    const allNames = (await all.listTools()).tools.map((t) => t.name);
    expect(allNames).toEqual(
      expect.arrayContaining(['create_release', 'list_releases', 'freeze_release']),
    );
  });

  it('create_release forwards name and optional basedOn, keys and freezePrevious', async () => {
    const createRelease = vi.fn(async () => ({ projectId: 'p1', created: true }));
    const client = await connect({ createRelease });

    const res = await call(client, 'create_release', {
      projectId: 'p1',
      name: '2.15.0',
      basedOn: '2.14.0',
      keys: ['k1', { namespace: 'common', identifier: 'hello' }],
      freezePrevious: false,
    });
    expect(res.isError).toBeFalsy();
    expect(res.json).toEqual({ projectId: 'p1', created: true });
    expect(createRelease).toHaveBeenLastCalledWith('p1', {
      name: '2.15.0',
      basedOn: '2.14.0',
      keys: ['k1', { namespace: 'common', identifier: 'hello' }],
      freezePrevious: false,
    });

    await call(client, 'create_release', { projectId: 'p1', name: '2.16.0' });
    expect(createRelease).toHaveBeenLastCalledWith('p1', { name: '2.16.0' });
  });

  it('create_release rejects invalid keys payloads', async () => {
    const createRelease = vi.fn(async () => ({}));
    const client = await connect({ createRelease });
    const res = (await client.callTool({
      name: 'create_release',
      arguments: { projectId: 'p1', name: '2.15.0', keys: [{ namespace: 'common' }] },
    })) as ToolResult;
    expect(res.isError).toBe(true);
    expect(createRelease).not.toHaveBeenCalled();
  });

  it('create_release surfaces host errors (e.g. 409 release_not_open)', async () => {
    const client = await connect({
      createRelease: async () => {
        throw new Error('release_not_open (409): Release "2.14.0" is frozen');
      },
    });
    const res = await call(client, 'create_release', { projectId: 'p1', name: '2.14.0' });
    expect(res.isError).toBe(true);
    expect(res.json.error).toContain('release_not_open (409)');
  });

  it('list_releases and freeze_release call the host with projectId and name', async () => {
    const listReleases = vi.fn(async () => ({ projectId: 'p1', releases: [] }));
    const freezeRelease = vi.fn(async () => ({ projectId: 'p1', changed: true }));
    const client = await connect({ listReleases, freezeRelease });

    expect((await call(client, 'list_releases', { projectId: 'p1' })).json).toEqual({
      projectId: 'p1',
      releases: [],
    });
    expect(listReleases).toHaveBeenCalledWith('p1');

    expect(
      (await call(client, 'freeze_release', { projectId: 'p1', name: '2.14.0' })).json,
    ).toEqual({
      projectId: 'p1',
      changed: true,
    });
    expect(freezeRelease).toHaveBeenCalledWith('p1', '2.14.0');
  });
});

describe('set_translation release passthrough (SR-06)', () => {
  const args = {
    projectId: 'p1',
    namespace: 'common',
    identifier: 'hello',
    lang: 'nl',
    value: 'Hallo',
  };

  it('calls the host exactly as before when release is omitted', async () => {
    const setTranslation = vi.fn(async () => ({ id: 't1' }));
    const client = await connect({ setTranslation });
    const res = await call(client, 'set_translation', args);
    expect(res.json).toEqual({ id: 't1' });
    expect(setTranslation).toHaveBeenCalledTimes(1);
    expect(setTranslation.mock.calls[0]).toEqual(['p1', 'common', 'hello', 'nl', 'Hallo']);
  });

  it('passes release as the 6th argument when provided', async () => {
    const setTranslation = vi.fn(async () => ({ id: 't1', release: '2.15.0' }));
    const client = await connect({ setTranslation });
    const res = await call(client, 'set_translation', { ...args, release: '2.15.0' });
    expect(res.json).toEqual({ id: 't1', release: '2.15.0' });
    expect(setTranslation.mock.calls[0]).toEqual([
      'p1',
      'common',
      'hello',
      'nl',
      'Hallo',
      '2.15.0',
    ]);
  });
});

describe('variant MCP tools (VAR-07)', () => {
  it('omits variant tools when not wired on the host context', async () => {
    const client = await connect({});
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).not.toContain('list_variants');
    expect(names).not.toContain('generate_variant_overrides');
  });

  it('list_variants forwards projectId and optional includeArchived', async () => {
    const listVariants = vi.fn(async () => ({
      projectId: 'p1',
      variants: [{ slug: 'tickets', name: 'Tickets' }],
    }));
    const client = await connect({ listVariants });
    const res1 = await call(client, 'list_variants', { projectId: 'p1' });
    expect(res1.isError).toBeFalsy();
    expect(res1.json).toEqual({
      projectId: 'p1',
      variants: [{ slug: 'tickets', name: 'Tickets' }],
    });
    expect(listVariants.mock.calls[0]).toEqual(['p1']);

    await call(client, 'list_variants', { projectId: 'p1', includeArchived: true });
    expect(listVariants.mock.calls[1]).toEqual(['p1', { includeArchived: true }]);
  });

  it('generate_variant_overrides forwards options including dryRun and returns errors cleanly', async () => {
    const generateVariantOverrides = vi.fn(async () => ({
      dryRun: true,
      totalKeys: 3,
      totalPairs: 6,
    }));
    const client = await connect({ generateVariantOverrides });
    const res = await call(client, 'generate_variant_overrides', {
      projectId: 'p1',
      slug: 'tickets',
      languages: ['nl', 'de'],
      skipExisting: true,
      dryRun: true,
    });
    expect(res.isError).toBeFalsy();
    expect(res.json).toEqual({ dryRun: true, totalKeys: 3, totalPairs: 6 });
    expect(generateVariantOverrides).toHaveBeenCalledWith('p1', 'tickets', {
      languages: ['nl', 'de'],
      skipExisting: true,
      dryRun: true,
    });

    const failing = await connect({
      generateVariantOverrides: vi.fn(async () => {
        throw new Error('variant_archived (409): Variant is archived');
      }),
    });
    const errRes = await call(failing, 'generate_variant_overrides', {
      projectId: 'p1',
      slug: 'old',
    });
    expect(errRes.isError).toBe(true);
    expect(errRes.content[0]?.text).toContain('variant_archived');
  });
});
