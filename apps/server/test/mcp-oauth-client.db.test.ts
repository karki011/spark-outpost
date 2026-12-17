import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { McpSignInFlow, UserMcpList, UserMcpServer } from '@spark-outpost/contracts';
import { createMcpOAuth, MCP_SIGN_IN_PORT_BUSY, type McpOAuth } from '../src/mcp/oauth.ts';
import { launchOf, resolveUserServer } from '../src/mcp/launch.ts';
import { MCP_SIGN_IN_KEPT, readSignIn } from '../src/mcp/oauth-store.ts';
import { saveManualServer } from '../src/mcp/save.ts';
import { listUserMcp } from '../src/mcp/store.ts';
import { memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { createApp } from '../src/api/app.ts';
import { LOCAL_HEADERS, ORIGIN, testAppOptions } from './app-support.ts';
import { fakeMcpAuth, type FakeMcpAuth } from './fake-mcp-auth.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let fake: FakeMcpAuth;
let secrets: SecretStore;
let oauth: McpOAuth;
let app: ReturnType<typeof createApp>;
let tokenGate: { open: Promise<void>; reached: () => void } | null;

beforeEach(async () => {
  tokenGate = null;
  t = await createTestDb();
  fake = await fakeMcpAuth();
  secrets = memorySecretStore();
  oauth = createMcpOAuth({
    db: t.db,
    secrets,
    fetch: async (input, init) => {
      const gate = tokenGate;
      if (gate && String(input).endsWith('/token')) {
        gate.reached();
        await gate.open;
      }
      return fetch(input, init);
    },
  });
  app = createApp({ ...testAppOptions(t, { secrets }), mcpOAuth: oauth });
});

afterEach(async () => {
  await fake.close();
  await t.cleanup();
});

const get = (path: string) => request(app).get(path).set(LOCAL_HEADERS);
const send = (method: 'post' | 'put', path: string, body: object = {}) =>
  request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN).send(body);

const BELOW_EPHEMERAL = { first: 20000, count: 10000 };

async function freePort(): Promise<number> {
  for (;;) {
    const port = BELOW_EPHEMERAL.first + randomInt(BELOW_EPHEMERAL.count);
    const probe = createServer();
    const open = await new Promise<boolean>((resolve) => {
      probe.once('error', () => resolve(false));
      probe.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (!open) continue;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    return port;
  }
}

const body = (oauthClient: object | null | undefined) => ({
  name: 'slack',
  transport: 'http',
  command: null,
  args: [],
  url: fake.serverUrl,
  env: {},
  headers: {},
  ...(oauthClient === undefined ? {} : { oauthClient }),
});

async function listed(): Promise<UserMcpServer> {
  const list = (await get('/api/mcp/servers').expect(200)).body as UserMcpList;
  return list.servers[0]!;
}

async function startSignIn(server: UserMcpServer): Promise<McpSignInFlow> {
  return (await send('post', `/api/mcp/servers/${server.id}/sign-in`).expect(200))
    .body as McpSignInFlow;
}

describe('Signing in to an MCP server with an app you registered', () => {
  it('uses your client ID and fixed callback address and never registers itself', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: 'app-secret', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    expect(server.oauthClient).toEqual({
      clientId: 'my-app',
      callbackPort: port,
      secretSaved: true,
    });
    const flow = await startSignIn(server);
    const asked = new URL(flow.authorizeUrl!);
    expect(asked.searchParams.get('client_id')).toBe('my-app');
    expect(asked.searchParams.get('redirect_uri')).toBe(`http://localhost:${port}/callback`);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    expect(fake.registrations).toHaveLength(0);
    expect((await listed()).signIn).toBe('signed_in');
    const row = await t.db.query('SELECT to_jsonb(s) AS row FROM mcp_servers s');
    expect(JSON.stringify([row.rows, await listed()])).not.toContain('app-secret');
  });

  it('listens on any free port when no callback port is set', async () => {
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: null };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    expect(server.oauthClient).toMatchObject({ secretSaved: false });
    const flow = await startSignIn(server);
    const asked = new URL(flow.authorizeUrl!);
    expect(asked.searchParams.get('client_id')).toBe('my-app');
    expect(asked.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(fake.registrations).toHaveLength(0);
  });

  it('says so when the callback port is taken', async () => {
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve));
    const { port } = holder.address() as AddressInfo;
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const flow = await startSignIn(await listed());
    holder.close();
    expect(flow).toMatchObject({ status: 'failed', message: MCP_SIGN_IN_PORT_BUSY });
  });

  it('keeps the secret when an edit leaves it empty and signs out when the app changes', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: 'app-secret', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    await send(
      'put',
      `/api/mcp/servers/${server.id}`,
      body({ ...client, clientSecret: '' }),
    ).expect(200);
    expect(await listed()).toMatchObject({
      signIn: 'signed_in',
      oauthClient: { secretSaved: true },
    });
    await send('put', `/api/mcp/servers/${server.id}`, body(undefined)).expect(200);
    expect(await listed()).toMatchObject({
      signIn: 'signed_in',
      oauthClient: { clientId: 'my-app' },
    });
    const other = { clientId: 'other-app', clientSecret: '', callbackPort: port };
    await send('put', `/api/mcp/servers/${server.id}`, body(other)).expect(200);
    expect(await listed()).toMatchObject({
      signIn: 'none',
      oauthClient: { clientId: 'other-app', secretSaved: false },
    });
    await send('put', `/api/mcp/servers/${server.id}`, body(null)).expect(200);
    expect((await listed()).oauthClient).toBeNull();
  });

  it('starts again on the same callback port while a sign-in is still waiting', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    expect((await startSignIn(server)).status).toBe('waiting');
    const again = await startSignIn(server);
    expect(again.status).toBe('waiting');
    await fake.authorize(again.authorizeUrl!);
    await oauth.settled(server.id);
    expect((await listed()).signIn).toBe('signed_in');
  });

  it('answers the fixed callback port on both loopback addresses', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    await startSignIn(server);
    const pages = await Promise.all(
      ['127.0.0.1', '[::1]'].map((host) =>
        fetch(`http://${host}:${port}/elsewhere`).then(
          (response) => response.status,
          () => null,
        ),
      ),
    );
    oauth.cancel(server.id);
    const hasIpv6 = Object.values(networkInterfaces())
      .flat()
      .some((address) => address?.address === '::1');
    expect(pages).toEqual([404, hasIpv6 ? 404 : null]);
  });

  it('never uses a saved sign-in for another client ID', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    const row = (await listUserMcp(t.db, t.workspaceId))[0]!;
    const headersFor = async (clientId: string) => {
      const launch = { ...launchOf(row), clientId };
      const config = await resolveUserServer(launch, secrets, (target, options) =>
        oauth.bearer(target, options),
      );
      return config.transport === 'stdio' ? {} : config.headers;
    };
    expect(launchOf(row).clientId).toBe('my-app');
    expect((await headersFor('my-app')).Authorization).toMatch(/^Bearer /);
    expect((await headersFor('other-app')).Authorization).toBeUndefined();
  });

  it('signs out when a save outside Settings changes what the sign-in was for', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    const row = (await listUserMcp(t.db, t.workspaceId)).find((entry) => entry.id === server.id)!;
    await saveManualServer({ db: t.db, workspaceId: t.workspaceId, secrets }, row, {
      name: 'slack',
      transport: 'stdio',
      command: 'slack-mcp',
      args: [],
      url: null,
      env: {},
      headers: {},
    });
    expect(await listed()).toMatchObject({ signIn: 'none', oauthClient: null });
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
  });

  it('sends your client secret when it signs in and when it renews', async () => {
    fake.clientSecret = 'app-secret';
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: 'app-secret', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    expect((await listed()).signIn).toBe('signed_in');
    const target = {
      id: server.id,
      url: fake.serverUrl,
      client: { clientId: 'my-app', clientSecret: 'app-secret', callbackPort: port },
    };
    const renewed = await oauth.bearer(target, { renew: true });
    expect(fake.accepts(`Bearer ${renewed}`)).toBe(true);
    expect(fake.tokenRequests.map((form) => form.get('client_secret'))).toEqual([
      'app-secret',
      'app-secret',
    ]);
  });

  it('does not sign in when the answer arrives after a sign-out', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    const exchanging = oauth.settled(server.id);
    await oauth.signOut(server.id);
    await exchanging;
    expect(oauth.flow(server.id).status).toBe('idle');
    expect((await listed()).signIn).toBe('none');
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
  });

  it('keeps the sign-in when an edit is refused', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    await send('post', '/api/mcp/servers', { ...body(null), name: 'taken' }).expect(201);
    const other = { clientId: 'other-app', clientSecret: '', callbackPort: port };
    await send('put', `/api/mcp/servers/${server.id}`, { ...body(other), name: 'taken' }).expect(
      400,
    );
    expect((await startSignIn(server)).status).toBe('waiting');
    await send('put', `/api/mcp/servers/${server.id}`, { ...body(other), name: 'taken' }).expect(
      400,
    );
    expect(oauth.flow(server.id).status).toBe('waiting');
    oauth.cancel(server.id);
    const list = (await get('/api/mcp/servers').expect(200)).body as UserMcpList;
    expect(list.servers.find((entry) => entry.id === server.id)).toMatchObject({
      signIn: 'signed_in',
      oauthClient: { clientId: 'my-app' },
    });
  });

  it('does not say signed out while the saved sign-in could not be removed', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    const stuck: SecretStore = { ...secrets, delete: () => Promise.reject(new Error('locked')) };
    const stuckOauth = createMcpOAuth({ db: t.db, secrets: stuck });
    await expect(stuckOauth.signOut(server.id)).rejects.toThrow(MCP_SIGN_IN_KEPT);
    const blind: SecretStore = { ...stuck, fresh: () => Promise.reject(new Error('locked')) };
    const blindOauth = createMcpOAuth({ db: t.db, secrets: blind });
    await expect(blindOauth.signOut(server.id)).rejects.toThrow(MCP_SIGN_IN_KEPT);
    expect((await listed()).signIn).toBe('signed_in');
    const row = (await listUserMcp(t.db, t.workspaceId))[0]!;
    const changed = {
      name: 'slack',
      transport: 'http' as const,
      command: null,
      args: [],
      url: fake.serverUrl,
      env: {},
      headers: {},
      oauthClient: { ...client, callbackPort: port + 1 },
    };
    await expect(
      saveManualServer({ db: t.db, workspaceId: t.workspaceId, secrets: stuck }, row, changed),
    ).rejects.toThrow(MCP_SIGN_IN_KEPT);
    expect(await listed()).toMatchObject({
      signIn: 'signed_in',
      oauthClient: { callbackPort: port },
    });
  });

  it('leaves nothing saved when a sign-out meets an exchange here or a renewal in another process', async () => {
    let hold: Promise<void> | null = null;
    let reached = () => {};
    const paused = createMcpOAuth({
      db: t.db,
      secrets,
      fetch: async (input, init) => {
        if (hold && String(input).endsWith('/token')) {
          reached();
          await hold;
        }
        return fetch(input, init);
      },
    });
    const pauseNext = () => {
      let release = () => {};
      hold = new Promise<void>((resolve) => (release = resolve));
      const arrived = new Promise<void>((resolve) => (reached = resolve));
      return { arrived, release };
    };
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const target = { id: server.id, url: fake.serverUrl, clientId: 'my-app', client };
    const exchange = pauseNext();
    const flow = await paused.start({ ...target, client: { ...client, clientSecret: null } });
    await fake.authorize(flow.authorizeUrl!);
    await exchange.arrived;
    const signedOut = paused.signOut(server.id);
    exchange.release();
    await signedOut;
    await paused.settled(server.id);
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
    expect(paused.flow(server.id).status).toBe('idle');
    expect((await listed()).signIn).toBe('none');

    hold = null;
    const again = await paused.start({ ...target, client: { ...client, clientSecret: null } });
    await fake.authorize(again.authorizeUrl!);
    await paused.settled(server.id);
    expect((await listed()).signIn).toBe('signed_in');
    const renewal = pauseNext();
    const renewing = paused.bearer({ id: server.id, url: fake.serverUrl }, { renew: true });
    await renewal.arrived;
    const elsewhere = oauth.signOut(server.id);
    renewal.release();
    await renewing;
    await elsewhere;
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
    expect((await listed()).signIn).toBe('none');
  });

  it('leaves nothing saved when a sign-out in another process meets a token write', async () => {
    let hold: Promise<void> | null = null;
    let reached = () => {};
    const slow: SecretStore = {
      ...secrets,
      set: async (id, value) => {
        const wait = hold;
        hold = null;
        if (wait) {
          reached();
          await wait;
        }
        await secrets.set(id, value);
      },
    };
    const slowOauth = createMcpOAuth({ db: t.db, secrets: slow });
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: null, callbackPort: port };
    await send('post', '/api/mcp/servers', body({ ...client, clientSecret: '' })).expect(201);
    const server = await listed();
    const target = { id: server.id, url: fake.serverUrl, client };
    const flow = await slowOauth.start(target);
    await fake.authorize(flow.authorizeUrl!);
    await slowOauth.settled(server.id);
    expect((await listed()).signIn).toBe('signed_in');
    let release = () => {};
    hold = new Promise<void>((resolve) => (release = resolve));
    const writing = new Promise<void>((resolve) => (reached = resolve));
    const renewing = slowOauth.bearer(target, { renew: true });
    await writing;
    const elsewhere = oauth.signOut(server.id);
    release();
    await renewing;
    await elsewhere;
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
    expect((await listed()).signIn).toBe('none');
  });

  it('saves nothing from an answer that an edit to the app overtook', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    let release = () => {};
    const open = new Promise<void>((resolve) => (release = resolve));
    const exchanging = new Promise<void>((reached) => (tokenGate = { open, reached }));
    await fake.authorize(flow.authorizeUrl!);
    await exchanging;
    const settled = oauth.settled(server.id);
    const moved = { ...client, callbackPort: await freePort() };
    await send('put', `/api/mcp/servers/${server.id}`, body(moved)).expect(200);
    release();
    await settled;
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
    expect(await listed()).toMatchObject({
      signIn: 'none',
      oauthClient: { callbackPort: moved.callbackPort },
    });
    expect(oauth.flow(server.id).status).toBe('idle');
  });

  it('refuses a callback port outside the allowed range', async () => {
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: 80 };
    await send('post', '/api/mcp/servers', body(client)).expect(400);
  });
});
