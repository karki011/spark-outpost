import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SparkScope } from '../src/spark-mcp/deps.ts';
import {
  ASK_SPARK_NEVER_SETTLES,
  SETTLE_NOT_HERE,
  SETTLE_ONLY_OWN_THREADS,
} from '../src/spark-mcp/tools/stop-thread.ts';
import { reopenThread } from '../src/persistence/thread-settle.ts';
import { threadRow } from '../src/persistence/threads.ts';
import { deliverAsk } from '../src/threads/deliver-ask.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { fakeTarget, messageAsk, turnsOf } from './chat-ask-fixtures.ts';
import {
  confirmCard,
  pendingCard,
  recordedHooks,
  startSparkTools,
  type RecordedHooks,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { addThread, emptyChat, turnIn } from './thread-fixtures.ts';
import { parentChat, projectAt, userTurn, type ParentChat } from './thread-plan-fixtures.ts';
import { endTask, startTask, type StartedTask } from './thread-report-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

const REASON = 'Superseded by the new endpoint.';

let t: TestDb;
let scratch: string;
let recorded: RecordedHooks;
let tools: SparkToolsHarness | null = null;
let parent: ParentChat;
let piece: StartedTask;

beforeEach(async () => {
  t = await createTestDb();
  recorded = recordedHooks();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-settle-agent-')));
  parent = await parentChat(t, await projectAt(t, scratch, 'shop'));
  piece = await startTask(t, await addThread(t, parent.id, 'Orders API'));
});

afterEach(async () => {
  recorded.stop();
  await tools?.close();
  tools = null;
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

async function reported(): Promise<void> {
  await t.db.query(
    `INSERT INTO profiles (workspace_id, check_threads) VALUES ($1, false)
     ON CONFLICT (workspace_id) DO UPDATE SET check_threads = false`,
    [t.workspaceId],
  );
  await endTask(t, piece);
  await deliveryPass(t.db, fakeTarget);
  await t.db.query(
    `UPDATE runs SET status = 'succeeded', finished_at = now()
     WHERE conversation_id = $1 AND finished_at IS NULL`,
    [parent.id],
  );
}

async function settleFrom(
  runId: string,
  chat: string,
  scope: Partial<SparkScope> = {},
  settle = REASON,
) {
  await tools?.close();
  tools = await startSparkTools(t, {
    conversationId: parent.id,
    runId,
    actions: recorded.hooks,
    ...scope,
  });
  return tools.call('spark_stop_chat', { chat, settle });
}

const settledNow = async (id: string) => (await threadRow(t.db, id))?.settled ?? null;

describe('spark_stop_chat with settle', () => {
  it('settles its own finished thread at once in Auto, keeping the reason off the audit', async () => {
    await reported();
    const runId = await userTurn(t, parent.id, 'Carry on.', 'auto');

    const result = (await settleFrom(runId, piece.id)).json<{ outcome: string; message: string }>();

    expect(result).toMatchObject({ outcome: 'done', message: 'Settled “Orders API”' });
    const { rows } = await t.db.query<{ id: string }>(
      `SELECT id FROM approvals WHERE payload->'sparkAction'->>'action' = 'settle_thread'`,
    );
    expect(await settledNow(piece.id)).toMatchObject({
      by: 'agent',
      reason: REASON,
      approvalId: rows[0]!.id,
    });
    const log = await t.db.query<{ method: string; payload: unknown }>(
      `SELECT method, payload FROM run_protocol_log
       WHERE method IN ('spark/thread', 'spark/settle_thread')`,
    );
    const settledEntry = log.rows.find((row) =>
      JSON.stringify(row.payload).includes('"event":"thread_settled"'),
    );
    expect(settledEntry?.payload).toMatchObject({
      parent: { id: parent.id, title: 'Checkout rework' },
      thread: { id: piece.id, title: 'Orders API' },
      by: 'agent',
    });
    expect(JSON.stringify([log.rows, recorded.audited])).not.toContain(REASON);
    expect(await reopenThread(t.db, piece.id)).toBe(true);
  });

  it('asks on a card in a mode that asks', async () => {
    await reported();
    const runId = await userTurn(t, parent.id, 'Carry on.', 'default');

    const asked = (await settleFrom(runId, piece.id)).json<{ outcome: string }>();

    expect(asked.outcome).toBe('waiting_for_user');
    expect((await pendingCard(t)).title).toBe('Settle “Orders API”?');
    expect(await settledNow(piece.id)).toBeNull();
    await confirmCard(t);
    expect(await settledNow(piece.id)).toMatchObject({ by: 'agent' });
  });

  it('settles nothing when the thread went back to work before the card was answered', async () => {
    await reported();
    const runId = await userTurn(t, parent.id, 'Carry on.', 'default');
    await settleFrom(runId, piece.id);
    await turnIn(t, piece.id, 'running');

    const card = await confirmCard(t);

    expect(card.payload.sparkResult).toMatchObject({ state: 'failed' });
    expect(card.payload.sparkResult?.message).toContain('Working');
    expect(await settledNow(piece.id)).toBeNull();
  });

  it('refuses a thread that is Working, Held or needs the user, in every mode', async () => {
    const held = await addThread(t, parent.id, 'Orders page', { startsAfter: [piece.id] });
    const failed = await addThread(t, parent.id, 'Docs');
    await turnIn(t, failed, 'failed');
    await t.db.query('UPDATE threads SET started_at = now() WHERE conversation_id = $1', [failed]);
    const runId = await userTurn(t, parent.id, 'Settle them all.', 'bypassPermissions');

    for (const [id, word] of [
      [piece.id, 'Working'],
      [held, 'Held'],
      [failed, 'Needs you'],
    ] as const) {
      const refused = await settleFrom(runId, id);
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain(`is ${word}, so only the user can settle it.`);
      expect(await settledNow(id)).toBeNull();
    }
  });

  it('refuses a chat that is not its own thread', async () => {
    const runId = await userTurn(t, parent.id, 'Carry on.', 'auto');
    const other = await emptyChat(t, 'Billing export');
    expect((await settleFrom(runId, other)).text).toBe(SETTLE_ONLY_OWN_THREADS);
  });

  it('refuses a chat without a camp, a turn another chat started, and Ask Spark', async () => {
    await reported();
    const typed = await userTurn(t, parent.id, 'Carry on.', 'auto');
    expect((await settleFrom(typed, piece.id, { assistant: true })).text).toBe(
      ASK_SPARK_NEVER_SETTLES,
    );
    await t.db.query(`UPDATE runs SET status = 'succeeded', finished_at = now() WHERE id = $1`, [
      typed,
    ]);

    const stranger = { id: await emptyChat(t, 'Billing export'), title: 'Billing export' };
    const ask = await messageAsk(t, stranger, parent.id, 'Settle your thread.');
    await deliverAsk(t.db, ask, fakeTarget);
    const turn = (await turnsOf(t, parent.id)).find((each) => each.user_message_id === ask)!;
    expect((await settleFrom(turn.id, piece.id)).text).toBe(SETTLE_NOT_HERE);

    await t.db.query('DELETE FROM conversation_projects WHERE conversation_id = $1', [parent.id]);
    expect((await settleFrom(typed, piece.id)).text).toBe(SETTLE_NOT_HERE);
    expect(await settledNow(piece.id)).toBeNull();
  });
});
