import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  sparkRunListQuerySchema,
  type SparkRun,
  type SparkRunListQuery,
} from '@spark-outpost/contracts';
import { listSparkRuns, sparkRunSummary } from '../src/spark-run/run-list.ts';
import { replaceChatTags } from '../src/spark-run/tags.ts';
import { createWorkItem } from '../src/spark-run/work-items.ts';
import {
  addRun,
  chatWithRun,
  keepFiles,
  makeAssistantChat,
  openPullRequest,
  raiseCard,
  terminalChat,
} from './spark-run-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

function query(input: Record<string, unknown> = {}): SparkRunListQuery {
  return sparkRunListQuerySchema.parse(input);
}

async function runs(input: Record<string, unknown> = {}): Promise<SparkRun[]> {
  return (await listSparkRuns(t.db, t.workspaceId, query(input))).runs;
}

async function runById(id: string): Promise<SparkRun> {
  return (await runs({ limit: 100 })).find((run) => run.id === id)!;
}

describe('Spark Run status words', () => {
  it('derives every word from the run and its chat', async () => {
    const waiting = await chatWithRun(t, 'Waiting', 'running');
    await raiseCard(t, waiting.runId);
    const working = await chatWithRun(t, 'Working', 'running');
    const queued = await chatWithRun(t, 'Queued', 'queued');
    const failed = await chatWithRun(t, 'Failed', 'failed');
    const unknown = await chatWithRun(t, 'Unknown', 'outcome_unknown');
    const stopped = await chatWithRun(t, 'Stopped', 'cancelled');
    const review = await chatWithRun(t, 'Review', 'succeeded');
    const reviewed = await addRun(t, review.conversationId, 'succeeded', 5);
    await keepFiles(t, reviewed, ['a.ts']);
    const done = await chatWithRun(t, 'Done', 'succeeded');

    expect((await runById(waiting.runId)).status).toBe('needs_you');
    expect((await runById(waiting.runId)).waitingCard).toMatchObject({ title: 'Run tests' });
    expect((await runById(working.runId)).status).toBe('working');
    expect((await runById(queued.runId)).status).toBe('queued');
    expect((await runById(failed.runId)).status).toBe('failed');
    expect((await runById(unknown.runId)).status).toBe('failed');
    expect((await runById(stopped.runId)).status).toBe('stopped');
    expect((await runById(reviewed)).status).toBe('ready_for_review');
    expect((await runById(review.runId)).status).toBe('done');
    expect((await runById(done.runId)).status).toBe('done');
  });

  it('says Needs you while the Terminal session of the latest run waits', async () => {
    const conversationId = await terminalChat(t, 'waiting_for_permission');
    const older = await addRun(t, conversationId, 'succeeded', 0);
    const latest = await addRun(t, conversationId, 'running', 5);
    expect((await runById(latest)).status).toBe('needs_you');
    expect((await runById(latest)).terminal).toBe(true);
    expect((await runById(older)).status).toBe('done');
  });

  it('counts each word in the summary and filters by status across pages', async () => {
    for (const title of ['One', 'Two', 'Three']) await chatWithRun(t, title, 'failed');
    for (const title of ['Four', 'Five']) await chatWithRun(t, title, 'succeeded');
    const { counts } = await sparkRunSummary(t.db, t.workspaceId, {});
    expect(counts).toMatchObject({ failed: 3, done: 2, working: 0, needs_you: 0 });
    const first = await listSparkRuns(t.db, t.workspaceId, query({ status: 'failed', limit: 2 }));
    expect(first.runs).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await listSparkRuns(
      t.db,
      t.workspaceId,
      query({ status: 'failed', limit: 2, cursor: first.nextCursor }),
    );
    expect(second.runs).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(await runs({ tag: 'outcome:done' })).toHaveLength(2);
    expect(await runs({ status: 'done', tag: 'outcome:failed' })).toEqual([]);
  });
});

describe('Spark Run list', () => {
  it('pages without gaps or repeats when runs share a timestamp', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      ids.push((await chatWithRun(t, `Same ${index}`)).runId);
    }
    await t.db.query(`UPDATE runs SET created_at = '2026-11-30T10:00:00.123456Z'`);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await listSparkRuns(
        t.db,
        t.workspaceId,
        query({ limit: 2, ...(cursor ? { cursor } : {}) }),
      );
      seen.push(...page.runs.map((run) => run.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual([...ids].sort().reverse());
  });

  it('leaves out hidden chats and child runs and flags archived chats', async () => {
    const shown = await chatWithRun(t, 'Shown');
    const crew = await chatWithRun(t, 'Crew');
    await t.db.query(`UPDATE conversations SET kind = 'crew' WHERE id = $1`, [crew.conversationId]);
    const assistant = await chatWithRun(t, 'Ask Spark');
    await makeAssistantChat(t, assistant.conversationId);
    const archived = await chatWithRun(t, 'Archived');
    await t.db.query(`UPDATE conversations SET archived_at = now() WHERE id = $1`, [
      archived.conversationId,
    ]);
    const child = await addRun(t, shown.conversationId, 'succeeded', 5);
    await t.db.query(
      `UPDATE runs SET parent_run_id = $2, role = 'spark', source = NULL,
         user_message_id = (SELECT user_message_id FROM runs WHERE id = $2)
       WHERE id = $1`,
      [child, shown.runId],
    );

    const listed = await runs();
    expect(listed.map((run) => run.id).sort()).toEqual([shown.runId, archived.runId].sort());
    expect(listed.find((run) => run.id === archived.runId)?.chatArchived).toBe(true);
  });

  it('derives way and tags and filters by them, by title and by time', async () => {
    const plain = await chatWithRun(t, 'Fix login');
    const tracked = await chatWithRun(t, 'Update docs');
    await createWorkItem(t.db, t.workspaceId, { conversationId: tracked.conversationId });
    await replaceChatTags(t.db, t.workspaceId, tracked.conversationId, [
      { key: 'team', value: 'web' },
    ]);

    const trackedRun = await runById(tracked.runId);
    expect(trackedRun.way).toBe('tracked');
    expect(trackedRun.workItemId).not.toBeNull();
    expect(trackedRun.tags).toEqual([
      { key: 'team', value: 'web', derived: false },
      { key: 'provider', value: 'fake', derived: true },
      { key: 'source', value: 'ui', derived: true },
      { key: 'way', value: 'tracked', derived: true },
      { key: 'outcome', value: 'done', derived: true },
    ]);
    expect((await runById(plain.runId)).way).toBe('plain');

    const ids = async (input: Record<string, unknown>) => (await runs(input)).map((run) => run.id);
    expect(await ids({ way: 'tracked' })).toEqual([tracked.runId]);
    expect(await ids({ way: 'plain' })).toEqual([plain.runId]);
    expect(await ids({ tag: 'team:web' })).toEqual([tracked.runId]);
    expect(await ids({ tag: ['team:web', 'way:plain'] })).toEqual([]);
    expect(await ids({ tag: 'provider:fake' })).toHaveLength(2);
    expect(await ids({ tag: 'environment:cloud' })).toEqual([]);
    expect(await ids({ q: 'LOGIN' })).toEqual([plain.runId]);
    expect(await ids({ q: '100%' })).toEqual([]);
    expect(await ids({ since: new Date(Date.now() + 60_000).toISOString() })).toEqual([]);
  });

  it('measures time, cards, files and the pull request from what is recorded', async () => {
    const chat = await chatWithRun(t, 'Measured', 'succeeded');
    await t.db.query(
      `UPDATE runs SET input_tokens = 100, output_tokens = 20, total_tokens = 120,
         subagent_tokens = 9, cost_usd = 0.25, cost_source = 'reported', tool_call_count = 4
       WHERE id = $1`,
      [chat.runId],
    );
    await raiseCard(t, chat.runId, true);
    await keepFiles(t, chat.runId, ['a.ts', 'b.ts']);
    await openPullRequest(t, chat.conversationId, chat.runId);

    const run = await runById(chat.runId);
    expect(run.status).toBe('ready_for_review');
    expect(run.pullRequest).toEqual({
      url: 'https://github.com/acme/widgets/pull/7',
      number: 7,
      state: 'open',
    });
    expect(run.measures).toMatchObject({
      queuedMs: 2000,
      workingMs: 5000,
      tokens: { input: 100, output: 20, total: 120, subagent: 9, cachedRead: null },
      costUsd: 0.25,
      costSource: 'reported',
      toolCalls: 4,
      cardsAsked: 1,
      filesChanged: 2,
      openedPullRequest: true,
    });
    expect(run.measures.cardWaitMs).toBeGreaterThanOrEqual(3000);
  });

  it('adds the usage of child runs to the run that started them', async () => {
    const chat = await chatWithRun(t, 'Workflow', 'succeeded');
    await t.db.query(
      `UPDATE runs SET input_tokens = 10, total_tokens = 10, cost_usd = 0.1,
         cost_source = 'reported', tool_call_count = 1 WHERE id = $1`,
      [chat.runId],
    );
    for (const cost of [0.2, 0.3]) {
      const child = await addRun(t, chat.conversationId, 'succeeded', 5);
      await t.db.query(
        `UPDATE runs SET parent_run_id = $2, role = 'spark', source = NULL,
           user_message_id = (SELECT user_message_id FROM runs WHERE id = $2),
           input_tokens = 100, total_tokens = 100, cost_usd = $3, cost_source = 'estimated',
           tool_call_count = 2
         WHERE id = $1`,
        [child, chat.runId, cost],
      );
    }

    const run = await runById(chat.runId);
    expect(run.measures.tokens).toMatchObject({ input: 210, total: 210, output: null });
    expect(run.measures.costUsd).toBeCloseTo(0.6);
    expect(run.measures.costSource).toBe('estimated');
    expect(run.measures.toolCalls).toBe(5);
  });

  it('keeps a card that was waiting when its run was stopped or recovered', async () => {
    const chat = await chatWithRun(t, 'Stopped with a card', 'cancelled');
    const stopped = await raiseCard(t, chat.runId);
    const automatic = await raiseCard(t, chat.runId);
    await t.db.query(
      `UPDATE approvals SET status = 'expired', decided_by = 'stop', decided_at = now()
       WHERE id = $1`,
      [stopped],
    );
    await t.db.query(
      `UPDATE approvals SET status = 'allowed', decided_by = 'policy', decided_at = now()
       WHERE id = $1`,
      [automatic],
    );

    const run = await runById(chat.runId);
    expect(run.measures.cardsAsked).toBe(1);
    expect(run.measures.cardWaitMs).toBeGreaterThanOrEqual(3000);
  });

  it('returns nothing for a cursor that names no run', async () => {
    await chatWithRun(t, 'Only');
    expect(await runs({ cursor: randomUUID() })).toEqual([]);
  });
});
