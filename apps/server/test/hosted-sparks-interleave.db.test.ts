import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/api/app.ts';
import type { Db } from '../src/persistence/db.ts';
import { newId } from '../src/persistence/ids.ts';
import { createHostedSparks, type HostedSparks } from '../src/hosted-sparks/service.ts';
import { recordHostedSparkCheck } from '../src/hosted-sparks/store.ts';
import { hostedSparkSecret, memorySecretStore, type SecretStore } from '../src/setup/secrets.ts';
import { localClient, testAppOptions } from './app-support.ts';
import { allowInBrowser, startLiveHostedSpark, type LiveHostedSpark } from './live-hosted-spark.ts';
import { createTestDb, type TestDb } from './support.ts';

type Point = 'token' | 'me' | 'get' | 'set' | 'revoke' | 'relink';
type Operation = 'install' | 'check' | 'signOut' | 'remove';

const RELINK_QUERY = 'UPDATE cloud_chats SET connection_id';

let t: TestDb;
let live: LiveHostedSpark;
let secrets: SecretStore;
let sparks: HostedSparks;
let client: ReturnType<typeof localClient>;
let armed: Point | null = null;
let failMe = false;
let failRelink = false;
let failQuery: string | null = null;
let failDelete = false;
let exchanged: string[] = [];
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
  if (path.endsWith('/api/hosted/app/token')) {
    const body = (await response.clone().json()) as { token?: string };
    if (body.token) exchanged.push(body.token);
    await pause('token');
  }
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
    async delete(provider) {
      if (failDelete) {
        failDelete = false;
        throw new Error('keychain refused');
      }
      await store.delete(provider);
    },
  };
}

function pausingDb(db: Db): Db {
  const query = async (...args: Parameters<Db['query']>) => {
    if (typeof args[0] === 'string' && args[0].includes(RELINK_QUERY)) {
      await pause('relink');
      if (failRelink) throw new Error('relink refused');
    }
    if (failQuery && typeof args[0] === 'string' && args[0].includes(failQuery)) {
      failQuery = null;
      throw new Error('database refused');
    }
    return (db.query as (...a: unknown[]) => unknown)(...args);
  };
  return new Proxy(db, {
    get: (target, prop) => (prop === 'query' ? query : Reflect.get(target, prop, target)),
  });
}

beforeEach(async () => {
  t = await createTestDb();
  live = await startLiveHostedSpark(t);
  secrets = pausingSecrets(memorySecretStore());
  armed = null;
  failMe = false;
  failRelink = false;
  failQuery = null;
  failDelete = false;
  exchanged = [];
  sparks = createHostedSparks({
    db: pausingDb(t.db),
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

async function added(): Promise<string> {
  const answer = await client
    .send('post', '/api/hosted-sparks', { address: live.origin })
    .expect(201);
  return answer.body.id as string;
}

async function connected(): Promise<string> {
  const id = await added();
  await signInThroughBrowser(id);
  await sparks.settled(id);
  return id;
}

interface Answer {
  status: number;
  body: { message?: string | null };
}

function loopbackClosed(error: unknown): boolean {
  const cause = error instanceof Error ? (error.cause as { code?: string } | undefined) : undefined;
  return cause?.code === 'ECONNREFUSED' || cause?.code === 'ECONNRESET';
}

async function signInThroughBrowser(id: string, email?: string): Promise<Answer> {
  const flow = await client.send('post', `/api/hosted-sparks/${id}/sign-in`);
  if (flow.status !== 200) return flow;
  await allowInBrowser(
    live,
    flow.body.authorizeUrl as string,
    await live.browserCookie(email),
  ).catch((error: unknown) => {
    if (!loopbackClosed(error)) throw error;
  });
  return flow;
}

function start(id: string, operation: Operation): Promise<Answer> {
  const requests = {
    install: () => signInThroughBrowser(id),
    check: () => client.send('post', `/api/hosted-sparks/${id}/check`).then((answer) => answer),
    signOut: () =>
      client.send('post', `/api/hosted-sparks/${id}/sign-out`).then((answer) => answer),
    remove: () => client.send('delete', `/api/hosted-sparks/${id}`).then((answer) => answer),
  };
  return requests[operation]();
}

function expectAnswer(answer: Answer, operation: Operation, afterRemove: boolean) {
  expect(afterRemove ? [200, 404] : [200]).toContain(answer.status);
  if (answer.status === 200 && (operation === 'signOut' || operation === 'remove')) {
    expect(answer.body.message).toBeNull();
  }
}

async function storedOf(id: string) {
  const rows = (await client.get('/api/hosted-sparks').expect(200)).body.connections as {
    id: string;
    status: string;
    signIn: { status: string };
  }[];
  return {
    row: rows.find((candidate) => candidate.id === id),
    stored: await secrets.get(hostedSparkSecret(id)),
  };
}

async function expectInvariants(id: string, expectStored: boolean) {
  const { row, stored } = await storedOf(id);
  expect(stored !== null).toBe(expectStored);
  expect(await issued()).toBe(stored ? 1 : 0);
  if (!row) return;
  expect(row.status).toBe(stored ? 'connected' : 'signed-out');
  expect(row.signIn.status).not.toBe('waiting');
  if (stored) {
    const me = await fetch(`${live.origin}/api/hosted/me`, {
      headers: { authorization: `Bearer ${stored}` },
    });
    expect(me.status).toBe(200);
  }
}

function storedAfter(order: readonly Operation[]): boolean {
  if (order.includes('remove')) return false;
  const lastInstall = order.lastIndexOf('install');
  const lastStop = order.lastIndexOf('signOut');
  return lastInstall > lastStop;
}

const POINTS: Record<Operation, Point[]> = {
  install: ['token', 'me', 'get', 'set', 'revoke'],
  check: ['get', 'me'],
  signOut: ['get', 'revoke'],
  remove: ['get', 'revoke'],
};
const OPERATIONS: Operation[] = ['install', 'check', 'signOut', 'remove'];
const CASES = OPERATIONS.flatMap((first) =>
  POINTS[first].flatMap((point) =>
    OPERATIONS.filter((second) => second !== first || first === 'install').map((second) => ({
      first,
      point,
      second,
    })),
  ),
);

describe('two credential operations, the second requested at each await of the first', () => {
  it.each(CASES)('$first paused at $point, then $second', async ({ first, point, second }) => {
    const id = await connected();
    arm(point);
    let answers: [Answer, Answer];
    try {
      const firstStarted = start(id, first);
      await expect.poll(() => hit).toBe(true);
      const firstSettled = sparks.settled(id);
      const secondStarted = start(id, second);
      await new Promise((resolve) => setTimeout(resolve, 30));
      release();
      answers = await Promise.all([firstStarted, secondStarted]);
      await firstSettled;
    } finally {
      release();
    }
    await sparks.settled(id);
    expectAnswer(answers[0], first, second === 'remove');
    expectAnswer(answers[1], second, first === 'remove');
    const removed = first === 'remove' || second === 'remove';
    expect((await storedOf(id)).row === undefined).toBe(removed);
    await expectInvariants(id, storedAfter(['install', first, second]));
    const stored = await secrets.get(hostedSparkSecret(id));
    if (stored) expect(stored).toBe(exchanged.at(-1));
  });

  it.each(['token', 'me'] as const)(
    'installs nothing from a sign-in cancelled while it was paused at %s',
    async (point) => {
      const id = await connected();
      const before = await secrets.get(hostedSparkSecret(id));
      arm(point);
      let finishing: Promise<unknown> | undefined;
      try {
        await signInThroughBrowser(id);
        await expect.poll(() => hit).toBe(true);
        finishing = sparks.settled(id);
        await client.send('delete', `/api/hosted-sparks/${id}/sign-in`).expect(200);
      } finally {
        release();
      }
      await finishing;
      expect(await secrets.get(hostedSparkSecret(id))).toBe(before);
      await expectInvariants(id, true);
    },
  );

  it.each(['get', 'set'] as const)(
    'says connected when Cancel arrives after the install began, paused at %s',
    async (point) => {
      const id = await connected();
      const before = await secrets.get(hostedSparkSecret(id));
      arm(point);
      let cancelling: Promise<{ status: number; body: { status: string } }> | undefined;
      try {
        await signInThroughBrowser(id);
        await expect.poll(() => hit).toBe(true);
        cancelling = client.send('delete', `/api/hosted-sparks/${id}/sign-in`).then((r) => r);
        await new Promise((resolve) => setTimeout(resolve, 30));
      } finally {
        release();
      }
      const answer = await cancelling;
      await sparks.settled(id);
      expect([answer.status, answer.body.status]).toEqual([200, 'connected']);
      const stored = await secrets.get(hostedSparkSecret(id));
      expect(stored).not.toBe(before);
      expect(stored).toBe(exchanged.at(-1));
      await expectInvariants(id, true);
    },
  );

  it('revokes the new token and keeps the old one when the account check fails', async () => {
    const id = await connected();
    const before = await secrets.get(hostedSparkSecret(id));
    failMe = true;
    await signInThroughBrowser(id);
    await sparks.settled(id);
    expect(await secrets.get(hostedSparkSecret(id))).toBe(before);
    await expectInvariants(id, true);
  });
});

describe('a step that fails while the credential is ended', () => {
  it('leaves sign-out retryable when the status write fails', async () => {
    const id = await connected();
    failQuery = `SET status = $3`;
    await client.send('post', `/api/hosted-sparks/${id}/sign-out`).expect(500);
    expect(await secrets.get(hostedSparkSecret(id))).not.toBeNull();
    await expectInvariants(id, true);
    const retried = await client.send('post', `/api/hosted-sparks/${id}/sign-out`).expect(200);
    expect(retried.body.message).toBeNull();
    await expectInvariants(id, false);
  });

  it('leaves remove retryable when the row delete fails', async () => {
    const id = await connected();
    failQuery = 'DELETE FROM hosted_spark_connections';
    await client.send('delete', `/api/hosted-sparks/${id}`).expect(500);
    await expectInvariants(id, true);
    const retried = await client.send('delete', `/api/hosted-sparks/${id}`).expect(200);
    expect(retried.body.message).toBeNull();
    expect((await storedOf(id)).row).toBeUndefined();
    expect(await issued()).toBe(0);
  });

  it('still revokes the token when the keychain delete fails after the row is gone', async () => {
    const id = await connected();
    failDelete = true;
    await client.send('delete', `/api/hosted-sparks/${id}`).expect(500);
    expect((await storedOf(id)).row).toBeUndefined();
    expect(await issued()).toBe(0);
  });

  it('records connected after a call even when another call marked it unreachable meanwhile', async () => {
    const id = await connected();
    arm('me');
    let calling: Promise<unknown> | undefined;
    try {
      calling = sparks.call(id, '/api/hosted/me', z.unknown());
      await expect.poll(() => hit).toBe(true);
      await recordHostedSparkCheck(t.db, t.workspaceId, id, {
        status: 'unreachable',
        statusMessage: 'Could not reach it.',
      });
    } finally {
      release();
    }
    await calling;
    expect((await storedOf(id)).row?.status).toBe('connected');
  });
});

async function orphanedChat(): Promise<string> {
  const chatId = newId();
  await t.db.query(
    `INSERT INTO cloud_chats (id, workspace_id, spark_name, spark_origin, title, start_state)
     VALUES ($1, $2, 'Old Spark', $3, 'Earlier chat', 'started')`,
    [chatId, t.workspaceId, live.origin],
  );
  return chatId;
}

async function connectionOf(chatId: string): Promise<string | null> {
  const { rows } = await t.db.query<{ connection_id: string | null }>(
    `SELECT connection_id FROM cloud_chats WHERE id = $1`,
    [chatId],
  );
  return rows[0]!.connection_id;
}

describe('two sign-ins that both complete', () => {
  it('keeps the later sign-in when the older one resumes after it installed', async () => {
    const id = await connected();
    arm('me');
    let older: Promise<unknown> | undefined;
    let newerToken: string | null | undefined;
    try {
      await signInThroughBrowser(id, 'older@example.com');
      await expect.poll(() => hit).toBe(true);
      older = sparks.settled(id);
      await signInThroughBrowser(id, 'newer@example.com');
      await sparks.settled(id);
      newerToken = await secrets.get(hostedSparkSecret(id));
      expect(newerToken).toBe(exchanged.at(-1));
    } finally {
      release();
    }
    await older;
    expect(await secrets.get(hostedSparkSecret(id))).toBe(newerToken);
    await expectInvariants(id, true);
    const { rows } = await t.db.query<{ email: string }>(
      `SELECT email FROM hosted_spark_connections WHERE id = $1`,
      [id],
    );
    expect(rows[0]!.email).toBe('newer@example.com');
  });
});

describe('relinking cloud chats after a sign-in', () => {
  it('revokes the older token once a newer sign-in installs while the relink is paused', async () => {
    const id = await connected();
    arm('relink');
    let older: Promise<unknown> | undefined;
    try {
      await signInThroughBrowser(id);
      await expect.poll(() => hit).toBe(true);
      older = sparks.settled(id);
      const olderToken = await secrets.get(hostedSparkSecret(id));
      await signInThroughBrowser(id);
      await expect.poll(() => secrets.get(hostedSparkSecret(id))).not.toBe(olderToken);
      await expect.poll(issued).toBe(1);
    } finally {
      release();
    }
    await older;
    await sparks.settled(id);
    await expectInvariants(id, true);
  });

  it('stays connected when the relink fails and relinks on the next request', async () => {
    const chatId = await orphanedChat();
    const id = await added();
    failRelink = true;
    await signInThroughBrowser(id);
    await sparks.settled(id);
    expect(await connectionOf(chatId)).toBeNull();
    const failed = await storedOf(id);
    expect(failed.row?.status).toBe('connected');
    expect(failed.stored).not.toBeNull();
    await expect(sparks.call(id, '/api/hosted/me', z.unknown())).resolves.toBeTruthy();
    expect(await connectionOf(chatId)).toBeNull();
    failRelink = false;
    await client.get('/api/hosted-sparks').expect(200);
    expect(await connectionOf(chatId)).toBe(id);
    const { rows } = await t.db.query<{ relink_pending: boolean }>(
      `SELECT relink_pending FROM hosted_spark_connections WHERE id = $1`,
      [id],
    );
    expect(rows[0]!.relink_pending).toBe(false);
  });
});
