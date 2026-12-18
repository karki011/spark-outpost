import { randomInt } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMcpOAuth, MCP_SIGN_IN_SERVER_CHANGED, type McpOAuth } from '../src/mcp/oauth.ts';
import { readSignIn } from '../src/mcp/oauth-store.ts';
import { saveManualServer } from '../src/mcp/save.ts';
import { listUserMcp } from '../src/mcp/store.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { fakeMcpAuth, type FakeMcpAuth } from './fake-mcp-auth.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let fake: FakeMcpAuth;
let stored: SecretStore;
let secrets: SecretStore;
let oauth: McpOAuth;
let gate: { at: 'token' | 'write'; open: Promise<void>; reached: () => void } | null;

async function pass(at: 'token' | 'write') {
  const held = gate?.at === at ? gate : null;
  if (!held) return;
  gate = null;
  held.reached();
  await held.open;
}

function hold(at: 'token' | 'write') {
  let release = () => {};
  const open = new Promise<void>((resolve) => (release = resolve));
  const reached = new Promise<void>((resolve) => (gate = { at, open, reached: resolve }));
  return { reached, release };
}

beforeEach(async () => {
  t = await createTestDb();
  fake = await fakeMcpAuth();
  stored = memorySecretStore();
  gate = null;
  secrets = {
    ...stored,
    set: async (id, value) => {
      await pass('write');
      await stored.set(id, value);
    },
  };
  oauth = createMcpOAuth({
    db: t.db,
    secrets,
    fetch: async (input, init) => {
      if (String(input).endsWith('/token')) await pass('token');
      return fetch(input, init);
    },
  });
});

afterEach(async () => {
  await fake.close();
  await t.cleanup();
});

const body = (callbackPort: number, name = 'slack') => ({
  name,
  transport: 'http' as const,
  command: null,
  args: [],
  url: fake.serverUrl,
  env: {},
  headers: {},
  oauthClient: { clientId: 'my-app', clientSecret: '', callbackPort },
});

const row = async () => (await listUserMcp(t.db, t.workspaceId))[0]!;
const deps = () => ({ db: t.db, workspaceId: t.workspaceId, secrets: stored });

async function signingIn() {
  const port = 20000 + randomInt(10000);
  await saveManualServer(deps(), null, body(port));
  const server = await row();
  const client = { clientId: 'my-app', clientSecret: null, callbackPort: port };
  const flow = await oauth.start({ id: server.id, url: fake.serverUrl, client });
  return { server, port, authorizeUrl: flow.authorizeUrl! };
}

describe('An MCP sign-in that meets a change made elsewhere', () => {
  const editedDuringExchange = async (cancelSignIn?: (serverId: string) => void) => {
    const { server, port, authorizeUrl } = await signingIn();
    const exchange = hold('token');
    await fake.authorize(authorizeUrl);
    await exchange.reached;
    await saveManualServer(
      { ...deps(), ...(cancelSignIn ? { cancelSignIn } : {}) },
      server,
      body(port + 1),
    );
    exchange.release();
    await oauth.settled(server.id);
    expect(await readSignIn(stored, server.id, { fresh: true })).toBeNull();
    expect((await row()).signIn).toBe('none');
    return server.id;
  };

  it('saves nothing when another process changes the sign-in app during the exchange', async () => {
    const id = await editedDuringExchange();
    expect(oauth.flow(id)).toMatchObject({ status: 'failed', message: MCP_SIGN_IN_SERVER_CHANGED });
  });

  it('saves nothing and shows no sign-in when this process changes the sign-in app', async () => {
    const id = await editedDuringExchange((serverId) => void oauth.cancel(serverId));
    expect(oauth.flow(id)).toMatchObject({ status: 'idle' });
  });

  it('saves nothing when the settings were changed and changed back during the exchange', async () => {
    const { server, port, authorizeUrl } = await signingIn();
    const exchange = hold('token');
    await fake.authorize(authorizeUrl);
    await exchange.reached;
    await saveManualServer(deps(), server, body(port + 1));
    await saveManualServer(deps(), await row(), body(port));
    exchange.release();
    await oauth.settled(server.id);
    expect(await readSignIn(stored, server.id, { fresh: true })).toBeNull();
    expect((await row()).signIn).toBe('none');
    expect(oauth.flow(server.id)).toMatchObject({
      status: 'failed',
      message: MCP_SIGN_IN_SERVER_CHANGED,
    });
  });

  it('finishes the sign-in when the server is only renamed during the exchange', async () => {
    const { server, port, authorizeUrl } = await signingIn();
    const exchange = hold('token');
    await fake.authorize(authorizeUrl);
    await exchange.reached;
    await saveManualServer(deps(), server, body(port, 'slack two'));
    exchange.release();
    await oauth.settled(server.id);
    expect(oauth.flow(server.id)).toMatchObject({ status: 'connected' });
    expect((await row()).signIn).toBe('signed_in');
  });

  it('saves nothing when the sign-in started from settings an edit had already replaced', async () => {
    const port = 20000 + randomInt(9000);
    await saveManualServer(deps(), null, body(port));
    const server = await row();
    const read = { clientId: 'my-app', clientSecret: null, callbackPort: port };
    await saveManualServer(deps(), server, body(port + 1));
    const flow = await oauth.start({ id: server.id, url: fake.serverUrl, client: read });
    expect(flow).toMatchObject({ status: 'failed', message: MCP_SIGN_IN_SERVER_CHANGED });
    expect((await readSignIn(stored, server.id, { fresh: true }))?.attempt).toBeUndefined();
    expect((await row()).signIn).toBe('none');
  });

  it('keeps the saved sign-in when a second sign-in is started and abandoned', async () => {
    const { server, port, authorizeUrl } = await signingIn();
    await fake.authorize(authorizeUrl);
    await oauth.settled(server.id);
    const before = (await readSignIn(stored, server.id, { fresh: true }))?.tokens;
    expect(before).toBeDefined();
    const client = { clientId: 'my-app', clientSecret: null, callbackPort: port };
    await oauth.start({ id: server.id, url: fake.serverUrl, client });
    oauth.cancel(server.id);
    expect((await readSignIn(stored, server.id, { fresh: true }))?.tokens).toEqual(before);
  });

  it('ends signed out when a sign-out arrives while the exchange saves its tokens', async () => {
    const { server, authorizeUrl } = await signingIn();
    const write = hold('write');
    await fake.authorize(authorizeUrl);
    await write.reached;
    const elsewhere = createMcpOAuth({ db: t.db, secrets: stored }).signOut(server.id);
    write.release();
    await oauth.settled(server.id);
    await elsewhere;
    expect(await readSignIn(stored, server.id, { fresh: true })).toBeNull();
    expect((await row()).signIn).toBe('none');
  });
});
