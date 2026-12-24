import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { createConversation } from '../src/persistence/conversations.ts';
import { duePulls, pullById } from '../src/persistence/tracked-pulls.ts';
import { pollWatch } from '../src/pr-follow-up/poller.ts';
import { memorySecretStore } from '../src/setup/secrets.ts';
import { startGithubGateway } from '../src/pr-tracking/gateway.ts';
import { guarded, forgetGuard } from '../src/ship/github/guard.ts';
import { createTestDb } from './support.ts';

it('reconciles only eligible watches, batches related events, rejects replays and reconnects', async () => {
  const t = await createTestDb();
  const { db, workspaceId } = t;
  const listener = await db.connect();
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  let gateway: ReturnType<typeof startGithubGateway> = null;
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Expected local TCP port');
    const connect = once(server, 'connection');
    const chat = await createConversation(db, workspaceId, randomUUID());
    const archived = await createConversation(db, workspaceId, randomUUID());
    await db.query('UPDATE conversations SET archived_at=now() WHERE id=$1', [archived.id]);
    const defer = () => db.query("UPDATE pr_watches SET next_poll_at=now()+interval '10 minutes'");
    const due = async () =>
      (
        await db.query<{ number: number }>(
          'SELECT number FROM pr_watches WHERE next_poll_at<=now() ORDER BY number',
        )
      ).rows.map(({ number }) => number);
    for (let n = 1; n <= 8; n++) {
      await db.query(
        `INSERT INTO pr_watches(id,workspace_id,conversation_id,host,owner,repo,number,url,branch,head_sha,phase,follow_up,rate_limit_until)
      VALUES($1,$2,$3,'github.com','Acme',$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          randomUUID(),
          workspaceId,
          n === 6 ? archived.id : chat.id,
          n === 4 ? 'other' : 'widgets',
          n,
          'https://github.com/Acme/widgets/pull/' + n,
          'change-' + n,
          String(n).repeat(40),
          n === 5 ? 'done' : 'watching',
          n !== 7,
          n === 8 ? new Date(Date.now() + 3600000) : null,
        ],
      );
    }
    await defer();
    const token = 'e'.repeat(48);
    gateway = startGithubGateway(db, {
      SPARK_GITHUB_GATEWAY_URL: 'ws://127.0.0.1:' + address.port,
      SPARK_GITHUB_GATEWAY_TOKEN: token,
      SPARK_GITHUB_GATEWAY_REPO: 'acme/widgets',
      SPARK_GITHUB_GATEWAY_REPO_ID: '42',
    });
    const [ws, req] = await connect;
    expect(req.url).toBe('/v1/events');
    expect(req.headers.authorization).toBe('Bearer ' + token);
    await expect.poll(due).toEqual([1, 2, 3]);
    const watch = (await duePulls(db, new Date())).find((pull) => pull.number === 1)!;
    let started = false;
    let release = () => {};
    const held = new Promise<null>((resolve) => {
      release = () => resolve(null);
    });
    const deps = {
      db,
      github: {
        secrets: memorySecretStore(),
        runCommand: async () => {
          throw Error('Unexpected command');
        },
        locateGh: async () => null,
        fetch,
      },
      branchPrefix: 'spark',
      connect: () => {
        started = true;
        return held;
      },
    };
    const running = pollWatch(deps, watch);
    await expect.poll(() => started).toBe(true);
    ws.send(JSON.stringify({ repoId: '42', numbers: [1], delivery: 'e'.repeat(64) }));
    try {
      await expect
        .poll(async () => (await pullById(db, watch.id))?.gatewayGeneration)
        .not.toBe(watch.gatewayGeneration);
    } finally {
      release();
    }
    const saved = await running;
    expect(await due()).toContain(1);
    await pollWatch(deps, saved);
    expect(await due()).not.toContain(1);
    const second = await pullById(db, watch.id);
    ws.send(JSON.stringify({ repoId: '42', numbers: [1], delivery: '9'.repeat(64) }));
    await expect.poll(due).toContain(1);
    const reset = Math.ceil(Date.now() / 1000) + 35;
    const quota = { workspaceId, host: 'github.com', method: 'app' as const };
    const low: Record<string, string> = {
      'x-ratelimit-remaining': '1',
      'x-ratelimit-limit': '100',
      'x-ratelimit-reset': String(reset),
    };
    await guarded(
      async () => ({ status: 200, data: null, header: (name) => low[name] ?? null }),
      quota,
      Date.now,
    )('GET', '/user');
    try {
      const paced = await pollWatch(deps, second!);
      expect(paced.nextPollAt.getTime()).toBe(reset * 1000);
      expect(await due()).not.toContain(1);
    } finally {
      forgetGuard(quota);
    }
    const afterReset = await pullById(db, watch.id);
    ws.send(JSON.stringify({ repoId: '42', numbers: [1], delivery: '8'.repeat(64) }));
    await expect
      .poll(async () => (await pullById(db, watch.id))?.gatewayGeneration)
      .not.toBe(afterReset?.gatewayGeneration);
    expect((await pullById(db, watch.id))?.nextPollAt.getTime()).toBe(reset * 1000);
    const restarted = await pollWatch(deps, afterReset!);
    expect(restarted.nextPollAt.getTime()).toBe(reset * 1000);
    const stored = await db.query<{ gateway_defer_until: Date }>(
      'SELECT gateway_defer_until FROM pr_watches WHERE id=$1',
      [watch.id],
    );
    expect(stored.rows[0]?.gateway_defer_until.getTime()).toBe(reset * 1000);
    await db.query(
      "UPDATE pr_watches SET gateway_defer_until=now()-interval '1 second' WHERE id=$1",
      [watch.id],
    );
    await defer();
    const socket: WebSocket = ws;
    const one = { repoId: '42', delivery: 'a'.repeat(64), numbers: [1] };
    socket.send('invalid');
    socket.send(JSON.stringify({ ...one, numbers: [3], repoId: '41' }));
    socket.send(JSON.stringify({ ...one, numbers: [3], delivery: 'wrong' }));
    socket.send(JSON.stringify(one));
    socket.send(
      JSON.stringify({ ...one, numbers: [], sha: '2'.repeat(40), delivery: 'b'.repeat(64) }),
    );
    await expect.poll(due).toEqual([1, 2]);
    await defer();
    socket.send(JSON.stringify(one));
    socket.send(JSON.stringify({ ...one, numbers: [3], delivery: 'c'.repeat(64) }));
    await expect.poll(due).toEqual([3]);
    await defer();
    await listener.query('LISTEN changes');
    const hints: string[] = [];
    listener.on('notification', (event) => {
      if (event.payload?.includes('github_hint')) hints.push(event.payload);
    });
    socket.send(JSON.stringify({ ...one, numbers: [9999], delivery: 'd'.repeat(64) }));
    await expect.poll(() => hints.length).toBeGreaterThan(0);
    expect(await due()).toEqual([]);
    const key = { workspaceId, host: 'github.com', method: 'app' as const };
    const headers: Record<string, string> = {
      'x-ratelimit-remaining': '1',
      'x-ratelimit-limit': '100',
      'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 300),
    };
    await guarded(
      async () => ({ status: 200, data: null, header: (name) => headers[name] ?? null }),
      key,
      Date.now,
    )('GET', '/user');
    try {
      socket.send(JSON.stringify({ ...one, delivery: 'f'.repeat(64) }));
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(await due()).toEqual([]);
    } finally {
      forgetGuard(key);
    }
    await expect.poll(due, { timeout: 6000 }).toEqual([1]);
    await defer();
    socket.close();
    await expect.poll(due, { timeout: 6000 }).toEqual([1, 2, 3]);
  } finally {
    listener.release(true);
    await gateway?.stop();
    for (const client of server.clients) client.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await t.cleanup();
  }
}, 30000);
