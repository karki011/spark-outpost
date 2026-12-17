import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { McpSignInFlow, UserMcpList, UserMcpServer } from '@spark-outpost/contracts';
import { createMcpOAuth, MCP_SIGN_IN_PORT_BUSY, type McpOAuth } from '../src/mcp/oauth.ts';
import { readSignIn } from '../src/mcp/oauth-store.ts';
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

beforeEach(async () => {
  t = await createTestDb();
  fake = await fakeMcpAuth();
  secrets = memorySecretStore();
  oauth = createMcpOAuth({ db: t.db, secrets });
  app = createApp({ ...testAppOptions(t, { secrets }), mcpOAuth: oauth });
});

afterEach(async () => {
  await fake.close();
  await t.cleanup();
});

const get = (path: string) => request(app).get(path).set(LOCAL_HEADERS);
const send = (method: 'post' | 'put', path: string, body: object = {}) =>
  request(app)[method](path).set(LOCAL_HEADERS).set('Origin', ORIGIN).send(body);

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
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
    expect(pages[0]).toBe(404);
    expect([404, null]).toContain(pages[1]);
  });

  it('never uses a saved sign-in for another client ID', async () => {
    const port = await freePort();
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: port };
    await send('post', '/api/mcp/servers', body(client)).expect(201);
    const server = await listed();
    const flow = await startSignIn(server);
    await fake.authorize(flow.authorizeUrl!);
    await oauth.settled(server.id);
    const target = (clientId: string) => ({
      id: server.id,
      url: fake.serverUrl,
      client: { clientId, clientSecret: null, callbackPort: port },
    });
    expect(await oauth.bearer(target('my-app'))).toEqual(expect.any(String));
    expect(await oauth.bearer(target('other-app'))).toBeNull();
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
    expect((await listed()).signIn).toBe('none');
    expect(await readSignIn(secrets, server.id, { fresh: true })).toBeNull();
  });

  it('refuses a callback port outside the allowed range', async () => {
    const client = { clientId: 'my-app', clientSecret: '', callbackPort: 80 };
    await send('post', '/api/mcp/servers', body(client)).expect(400);
  });
});
