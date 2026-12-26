import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RunEvent } from '@spark-outpost/contracts';
import { startPluginReview } from '../src/agent-config/user-plugins/review-store.ts';
import { sendUserMessage } from '../src/persistence/conversations.ts';
import { insertHiddenRun } from '../src/persistence/hidden-runs.ts';
import {
  claimNextJob,
  PLUGIN_REVIEW_MAX_WAIT_SECONDS,
  type Lease,
} from '../src/persistence/jobs.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import { recoverExpiredLeases } from '../src/workflow/recovery.ts';
import type { Provider, ProviderOutput } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import { startWorker, type Worker } from '../src/workflow/worker.ts';
import { createTestDb, eventually, startChat, type TestDb } from './support.ts';

let t: TestDb;
let worker: Worker | null = null;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await worker?.stop();
  worker = null;
  await t.cleanup();
});

const MODEL = { provider: 'claude' as const, model: null, effort: null };

async function queueReview(pluginKey = 'tools@m'): Promise<string> {
  const request = { pluginKey, fingerprint: 'print-1', prompt: 'review' };
  expect(await startPluginReview(t.db, t.workspaceId, request, MODEL)).toBe(true);
  const { rows } = await t.db.query<{ run_id: string }>(
    'SELECT run_id FROM user_plugin_reviews WHERE plugin_key = $1',
    [pluginKey],
  );
  return rows[0]!.run_id;
}

const claim = () => claimNextJob(t.db, 30);

async function beginTurn(lease: Lease): Promise<void> {
  await appendRunEvent(t.db, lease, runEvents.started({ runId: lease.runId, threadId: 'thread' }), {
    transition: { status: 'running' },
  });
}

async function claimTurn(runId: string): Promise<Lease> {
  const lease = (await claim())!;
  expect(lease.runId).toBe(runId);
  await beginTurn(lease);
  return lease;
}

describe('plugin reviews wait for a starting chat turn', () => {
  it('starts at once when no chat turn is starting', async () => {
    const reviewRunId = await queueReview();
    expect((await claim())?.runId).toBe(reviewRunId);
  });

  it('lets a queued chat turn go first even when the review was queued earlier', async () => {
    await queueReview();
    const chat = await startChat(t, 'hello');
    expect((await claim())?.runId).toBe(chat.runId);
    expect(await claim()).toBeNull();
  });

  it.each<[string, RunEvent | RunEvent[]]>([
    ['text', runEvents.textStart('message-1')],
    ['thinking', runEvents.reasoningStart('message-1')],
    ['a tool call', runEvents.toolCallStart('call-1', 'Read')],
  ])('starts once the turn has begun its reply with %s', async (_name, first) => {
    const chat = await startChat(t, 'hello');
    const reviewRunId = await queueReview();
    const lease = await claimTurn(chat.runId);
    await appendRunEvent(t.db, lease, runEvents.stepStarted('Preparing'));
    expect(await claim()).toBeNull();
    for (const event of [first].flat()) await appendRunEvent(t.db, lease, event);
    expect((await claim())?.runId).toBe(reviewRunId);
  });

  it('starts when the turn ends without any reply', async () => {
    const chat = await startChat(t, 'hello');
    const reviewRunId = await queueReview();
    const lease = await claimTurn(chat.runId);
    expect(await claim()).toBeNull();
    await appendRunEvent(t.db, lease, runEvents.error('It broke', 'provider_error'), {
      transition: { status: 'failed', error: 'It broke' },
    });
    expect((await claim())?.runId).toBe(reviewRunId);
  });

  it('starts after a restart left the turn with an expired lease, and only once', async () => {
    const chat = await startChat(t, 'hello');
    const reviewRunId = await queueReview();
    const lease = await claimTurn(chat.runId);
    expect(await claim()).toBeNull();
    await t.db.query(
      `UPDATE jobs SET lease_expires_at = now() - interval '1 second' WHERE id = $1`,
      [lease.jobId],
    );
    expect(await recoverExpiredLeases(t.db)).toBe(1);
    expect((await claim())?.runId).toBe(reviewRunId);
    expect(await claim()).toBeNull();
  });

  it('stops waiting after the longest wait', async () => {
    const chat = await startChat(t, 'hello');
    const reviewRunId = await queueReview();
    await claimTurn(chat.runId);
    expect(await claim()).toBeNull();
    await t.db.query(
      `UPDATE jobs SET created_at = now() - make_interval(secs => $2) WHERE run_id = $1`,
      [reviewRunId, PLUGIN_REVIEW_MAX_WAIT_SECONDS + 1],
    );
    expect((await claim())?.runId).toBe(reviewRunId);
  });

  it('does not wait for a message queued behind a turn that is already replying', async () => {
    const chat = await startChat(t, 'hello');
    const lease = await claimTurn(chat.runId);
    await appendRunEvent(t.db, lease, runEvents.textStart('message-1'));
    await sendUserMessage(
      t.db,
      chat.conversationId,
      { id: randomUUID(), content: 'and then' },
      { provider: 'fake' },
      t.workspaceId,
    );
    const reviewRunId = await queueReview();
    expect((await claim())?.runId).toBe(reviewRunId);
  });

  it('does not wait for another background run, and holds no chat turn back', async () => {
    const hidden = await insertHiddenRun(t.db, t.workspaceId, {
      title: 'Morning brief',
      archived: true,
      prompt: 'brief',
      ...MODEL,
    });
    const reviewRunId = await queueReview();
    expect((await claim())?.runId).toBe(hidden.runId);
    expect((await claim())?.runId).toBe(reviewRunId);
    const chat = await startChat(t, 'hello');
    expect((await claim())?.runId).toBe(chat.runId);
  });

  it('queues one review for a plugin fingerprint while the first one waits', async () => {
    const chat = await startChat(t, 'hello');
    await queueReview();
    await claimTurn(chat.runId);
    const request = { pluginKey: 'tools@m', fingerprint: 'print-1', prompt: 'review' };
    expect(await startPluginReview(t.db, t.workspaceId, request, MODEL)).toBe(false);
    expect(await startPluginReview(t.db, t.workspaceId, request, MODEL, true)).toBe(false);
    const { rows } = await t.db.query(`SELECT 1 FROM runs WHERE role = 'digest'`);
    expect(rows).toHaveLength(1);
  });

  it('runs the review only after the chat agent has begun its reply', async () => {
    const order: string[] = [];
    let reply = () => {};
    const replyAllowed = new Promise<void>((resolve) => {
      reply = resolve;
    });
    const chatAgent: Provider = {
      name: 'fake',
      async *run(): AsyncIterable<ProviderOutput> {
        order.push('chat agent started');
        await replyAllowed;
        order.push('chat agent replied');
        yield { kind: 'text_delta', delta: 'Hello.' };
      },
    };
    const reviewAgent: Provider = {
      name: 'claude',
      async *run(): AsyncIterable<ProviderOutput> {
        order.push('review started');
        yield { kind: 'text_delta', delta: '{"findings":[]}' };
      },
    };
    const reviewRunId = await queueReview();
    const chat = await startChat(t, 'hello');
    worker = startWorker({
      db: t.db,
      runStore: pgRunStore(t.db),
      providers: new Map([
        ['fake', chatAgent],
        ['claude', reviewAgent],
      ]),
      leaseSeconds: 30,
      pollMs: 20,
      cancelPollMs: 20,
    });
    try {
      await eventually(async () => order.includes('chat agent started'));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(order).toEqual(['chat agent started']);
    } finally {
      reply();
    }
    const status = async (runId: string) =>
      (await t.db.query<{ status: string }>('SELECT status FROM runs WHERE id = $1', [runId]))
        .rows[0]!.status;
    await eventually(async () => (await status(reviewRunId)) === 'succeeded');
    await eventually(async () => (await status(chat.runId)) === 'succeeded');
    expect(order).toEqual(['chat agent started', 'chat agent replied', 'review started']);
  });
});
