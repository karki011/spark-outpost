import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/app.ts';
import { createHostedSparks, type HostedSparks } from '../src/hosted-sparks/service.ts';
import { hostedSparkSecret, memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { localClient, testAppOptions } from './app-support.ts';
import { allowInBrowser, startLiveHostedSpark, type LiveHostedSpark } from './live-hosted-spark.ts';
import { createTestDb, type TestDb } from './support.ts';

type Point = 'token' | 'me' | 'get' | 'set' | 'revoke';
type Action = 'signOut' | 'remove' | 'signIn' | 'check';

let t: TestDb;
let live: LiveHostedSpark;
let secrets: SecretStore;
let sparks: HostedSparks;
let client: ReturnType<typeof localClient>;
let armed: Point | null = null;
let failMe = false;
let hit = false;
let release = () => {};
let held: Promise<void> = Promise.resolve();

async function pause(point: Point) {
  if (armed !== point) return;
  armed = null;
  hit = true;
  await held;
}

function arm(point: Point) {
  hit = false;
  held = new Promise<void>((resolve) => {
    release = resolve;
  });
  armed = point;
}

const pausingFetch: typeof fetch = async (input, init) => {
  const path = String(input);
  if (path.endsWith('/api/hosted/me')) {
    await pause('me');
    if (failMe) return new Response('{}', { status: 500 });
  }
  if (path.endsWith('/api/hosted/app/sign-out')) await pause('revoke');
  const response = await fetch(input, init);
  if (path.endsWith('/api/hosted/app/token')) await pause('token');
  return response;
};

function pausingSecrets(store: SecretStore): SecretStore {
  return {
    ...store,
    async get(provider) {
      await pause('get');
      return store.get(provider);
    },
    async set(provider, secret) {
      await pause('set');
      await store.set(provider, secret);
    },
  };
}

beforeEach(async () => {
  t = await createTestDb();
  live = await startLiveHostedSpark(t);
  secrets = pausingSecrets(memorySecretStore());
  armed = null;
  failMe = false;
  sparks = createHostedSparks({
    db: t.db,
    workspaceId: t.workspaceId,
    secrets,
    fetch: pausingFetch,
    deviceName: 'Test Mac',
  });
  client = localClient(
    createApp({
      ...testAppOptions(t, { secrets }),
      hostedSparks: sparks,
      hostedSparkLoopback: true,
    }),
  );
});

afterEach(async () => {
  release();
  await live.close();
  await t.cleanup();
});

async function issued(): Promise<number> {
  return (await t.db.query(`SELECT 1 FROM hosted_app_tokens`)).rowCount ?? 0;
}

async function connected(): Promise<string> {
  const added = await client
    .send('post', '/api/hosted-sparks', { address: live.origin })
    .expect(201);
  const id = added.body.id as string;
  await signInThroughBrowser(id);
  await sparks.settled(id);
  return id;
}

async function signInThroughBrowser(id: string) {
  const flow = await client.send('post', `/api/hosted-sparks/${id}/sign-in`).expect(200);
  await allowInBrowser(live, flow.body.authorizeUrl as string, await live.browserCookie());
}

function act(id: string, action: Action): Promise<unknown> {
  const requests = {
    signOut: () => client.send('post', `/api/hosted-sparks/${id}/sign-out`),
    remove: () => client.send('delete', `/api/hosted-sparks/${id}`),
    signIn: () => client.send('post', `/api/hosted-sparks/${id}/sign-in`),
    check: () => client.send('post', `/api/hosted-sparks/${id}/check`),
  };
  return requests[action]().then((answer) => answer);
}

async function expectInvariants(id: string, action: Action) {
  const rows = (await client.get('/api/hosted-sparks').expect(200)).body.connections as {
    id: string;
    status: string;
    signIn: { status: string };
  }[];
  const row = rows.find((candidate) => candidate.id === id);
  const stored = await secrets.get(hostedSparkSecret(id));
  if (!row) {
    expect(stored).toBeNull();
    expect(await issued()).toBe(0);
    return;
  }
  expect(await issued()).toBe(stored ? 1 : 0);
  expect(row.status === 'connected').toBe(stored !== null);
  if (stored) {
    const me = await fetch(`${live.origin}/api/hosted/me`, {
      headers: { authorization: `Bearer ${stored}` },
    });
    expect(me.status).toBe(200);
  }
  expect(row.signIn.status === 'waiting').toBe(action === 'signIn');
}

const POINTS: Point[] = ['token', 'me', 'get', 'set', 'revoke'];
const ACTIONS: Action[] = ['signOut', 'remove', 'signIn', 'check'];
const CASES = POINTS.flatMap((point) => ACTIONS.map((action) => ({ point, action })));

describe('a second sign-in paused at each step', () => {
  it.each(CASES)('keeps the credential invariants at $point during $action', async (row) => {
    const id = await connected();
    arm(row.point);
    try {
      await signInThroughBrowser(id);
      await expect.poll(() => hit).toBe(true);
      const acting = act(id, row.action);
      await new Promise((resolve) => setTimeout(resolve, 20));
      release();
      await acting;
    } finally {
      release();
    }
    await sparks.settled(id);
    await expectInvariants(id, row.action);
  });

  it('revokes the new token and keeps the old one when the account check fails', async () => {
    const id = await connected();
    const before = await secrets.get(hostedSparkSecret(id));
    failMe = true;
    await signInThroughBrowser(id);
    await sparks.settled(id);
    expect(await secrets.get(hostedSparkSecret(id))).toBe(before);
    expect(await issued()).toBe(1);
    await expectInvariants(id, 'check');
  });
});

describe('a check paused while it reads the account', () => {
  it.each(['signOut', 'signIn'] as const)(
    'writes no status for a token %s has replaced',
    async (action) => {
      const id = await connected();
      arm('me');
      try {
        const checking = act(id, 'check');
        await expect.poll(() => hit).toBe(true);
        if (action === 'signOut') await act(id, 'signOut');
        else {
          await signInThroughBrowser(id);
          await sparks.settled(id);
        }
        release();
        await checking;
      } finally {
        release();
      }
      await expectInvariants(id, 'check');
    },
  );
});
