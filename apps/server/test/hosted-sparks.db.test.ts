import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hostedSparkListSchema, hostedSparkSchema } from '@spark-outpost/contracts';
import { createHostedSparks, type HostedSparks } from '../src/hosted-sparks/service.ts';
import { hostedSparkSecret, memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { createApp } from '../src/api/app.ts';
import { localClient, testAppOptions } from './app-support.ts';
import { allowInBrowser, startLiveHostedSpark, type LiveHostedSpark } from './live-hosted-spark.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let live: LiveHostedSpark;
let secrets: SecretStore;
let sparks: HostedSparks;
let tokenGate: Promise<void> | null = null;

const gatedFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (String(input).endsWith('/api/hosted/app/token')) await tokenGate;
  return response;
};

beforeEach(async () => {
  t = await createTestDb();
  live = await startLiveHostedSpark(t);
  secrets = memorySecretStore();
  tokenGate = null;
  sparks = createHostedSparks({
    db: t.db,
    workspaceId: t.workspaceId,
    secrets,
    fetch: gatedFetch,
    deviceName: 'Maya’s MacBook',
  });
});

afterEach(async () => {
  await live.close();
  await t.cleanup();
});

function localApp(loopback = true) {
  return localClient(
    createApp({
      ...testAppOptions(t, { secrets }),
      hostedSparks: sparks,
      hostedSparkLoopback: loopback,
    }),
  );
}

async function connected(client: ReturnType<typeof localClient>) {
  const added = await client
    .send('post', '/api/hosted-sparks', { address: live.origin })
    .expect(201);
  const id = added.body.id as string;
  const flow = await client.send('post', `/api/hosted-sparks/${id}/sign-in`).expect(200);
  expect(flow.body.status).toBe('waiting');
  const authorize = new URL(flow.body.authorizeUrl as string);
  expect(authorize.origin).toBe(live.origin);
  expect(authorize.searchParams.get('device')).toBe('Maya’s MacBook');
  await allowInBrowser(live, authorize.toString(), await live.browserCookie());
  await sparks.settled(id);
  return id;
}

describe('connecting a hosted Spark from the app', () => {
  it('signs in through the browser and keeps the token only in the secret store', async () => {
    const logs = vi.spyOn(console, 'log');
    const errors = vi.spyOn(console, 'error');
    const client = localApp();
    const id = await connected(client);
    const list = hostedSparkListSchema.parse(
      (await client.get('/api/hosted-sparks').expect(200)).body,
    );
    expect(list.connections).toEqual([
      expect.objectContaining({
        id,
        name: 'Team Spark',
        email: 'member@example.com',
        role: 'member',
        status: 'connected',
      }),
    ]);
    const token = await secrets.get(hostedSparkSecret(id));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await t.db.query(`SELECT * FROM hosted_spark_connections`);
    expect(JSON.stringify(rows.rows)).not.toContain(token);
    expect(JSON.stringify(list)).not.toContain(token);
    const printed = [...logs.mock.calls, ...errors.mock.calls].flat().map(String).join('\n');
    expect(printed).not.toContain(token);
    const options = await client.get(`/api/hosted-sparks/${id}/options`).expect(200);
    expect(options.body).toEqual({ canStart: false, reason: expect.any(String), repositories: [] });
  });

  it('signs out on both sides and keeps the connection; Remove forgets it', async () => {
    const client = localApp();
    const id = await connected(client);
    const token = (await secrets.get(hostedSparkSecret(id)))!;
    const out = await client.send('post', `/api/hosted-sparks/${id}/sign-out`).expect(200);
    expect(out.body.message).toBeNull();
    expect(hostedSparkSchema.parse(out.body.spark).status).toBe('signed-out');
    expect(await secrets.get(hostedSparkSecret(id))).toBeNull();
    expect((await t.db.query(`SELECT 1 FROM hosted_app_tokens`)).rowCount).toBe(0);
    const answer = await fetch(`${live.origin}/api/hosted/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(answer.status).toBe(401);
    await client.get(`/api/hosted-sparks/${id}/options`).expect(409);
    await client.send('delete', `/api/hosted-sparks/${id}`).expect(200);
    expect((await client.get('/api/hosted-sparks').expect(200)).body.connections).toEqual([]);
  });

  it('marks the connection signed out when the hosted Spark refuses the token', async () => {
    const client = localApp();
    const id = await connected(client);
    await t.db.query(`DELETE FROM hosted_app_tokens`);
    const refused = await client.get(`/api/hosted-sparks/${id}/options`).expect(409);
    expect(refused.body.error).toBe('Sign in to Team Spark again.');
    const list = (await client.get('/api/hosted-sparks').expect(200)).body;
    expect(list.connections[0].status).toBe('signed-out');
  });

  it('refuses an address that is not a plain https name', async () => {
    const client = localApp(false);
    for (const address of [
      'http://spark.example.com',
      'https://spark.example.com/path',
      'https://user@spark.example.com',
      'https://10.0.0.5',
      'https://spark.example.com:8443',
      live.origin,
    ]) {
      await client.send('post', '/api/hosted-sparks', { address }).expect(400);
    }
    await client.send('post', '/api/hosted-sparks', { address: 'spark.example.com' }).expect(201);
    await client.send('post', '/api/hosted-sparks', { address: 'spark.example.com' }).expect(409);
  });
});

describe('a sign-in still finishing', () => {
  let release = () => {};

  function holdTokens() {
    tokenGate = new Promise<void>((resolve) => {
      release = resolve;
    });
  }

  async function issued(): Promise<number> {
    return (await t.db.query(`SELECT 1 FROM hosted_app_tokens`)).rowCount ?? 0;
  }

  async function signInHeld(client: ReturnType<typeof localApp>) {
    const added = await client
      .send('post', '/api/hosted-sparks', { address: live.origin })
      .expect(201);
    const id = added.body.id as string;
    const flow = await client.send('post', `/api/hosted-sparks/${id}/sign-in`).expect(200);
    await allowInBrowser(live, flow.body.authorizeUrl as string, await live.browserCookie());
    await expect.poll(issued).toBe(1);
    return id;
  }

  it('is discarded and revoked when sign-out finishes first', async () => {
    holdTokens();
    const client = localApp();
    const id = await signInHeld(client);
    await client.send('post', `/api/hosted-sparks/${id}/sign-out`).expect(200);
    release();
    await sparks.settled(id);
    expect(await secrets.get(hostedSparkSecret(id))).toBeNull();
    const list = (await client.get('/api/hosted-sparks').expect(200)).body;
    expect(list.connections[0]).toMatchObject({ status: 'signed-out' });
    expect(await issued()).toBe(0);
  });

  it('is discarded and revoked when Remove finishes first', async () => {
    holdTokens();
    const client = localApp();
    const id = await signInHeld(client);
    await client.send('delete', `/api/hosted-sparks/${id}`).expect(200);
    release();
    await sparks.settled(id);
    expect(await secrets.get(hostedSparkSecret(id))).toBeNull();
    expect((await client.get('/api/hosted-sparks').expect(200)).body.connections).toEqual([]);
    expect(await issued()).toBe(0);
  });

  it('is discarded when a newer sign-in starts, and the newer one connects', async () => {
    holdTokens();
    const client = localApp();
    const id = await signInHeld(client);
    const second = await client.send('post', `/api/hosted-sparks/${id}/sign-in`).expect(200);
    release();
    await sparks.settled(id);
    expect(await secrets.get(hostedSparkSecret(id))).toBeNull();
    expect(await issued()).toBe(0);
    tokenGate = null;
    await allowInBrowser(live, second.body.authorizeUrl as string, await live.browserCookie());
    await sparks.settled(id);
    expect(await secrets.get(hostedSparkSecret(id))).toEqual(expect.any(String));
    const list = (await client.get('/api/hosted-sparks').expect(200)).body;
    expect(list.connections[0]).toMatchObject({ status: 'connected' });
    expect(await issued()).toBe(1);
  });
});
