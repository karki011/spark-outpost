import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ConversationTagsResponse,
  SparkRunBoardResponse,
  SparkRunListResponse,
  WorkItem,
  WorkItemDetail,
} from '@spark-outpost/contracts';
import { createTestApp, localClient } from './app-support.ts';
import { addRun, chatWithRun, keepFiles, terminalChat } from './spark-run-fixtures.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;

beforeEach(async () => {
  t = await createTestDb();
  app = createTestApp(t);
});

afterEach(async () => {
  await t.cleanup();
});

function client() {
  return localClient(app);
}

async function track(conversationId: string, title?: string): Promise<WorkItem> {
  const response = await client()
    .send('post', '/api/spark-run/work-items', { conversationId, ...(title ? { title } : {}) })
    .expect(201);
  return response.body as WorkItem;
}

async function board(): Promise<SparkRunBoardResponse> {
  return (await client().get('/api/spark-run/board').expect(200)).body as SparkRunBoardResponse;
}

function column(view: SparkRunBoardResponse, status: string): string[] {
  const found = view.columns.find((entry) => entry.status === status);
  return found?.cards.map((card) => card.workItem.title) ?? [];
}

describe('work items', () => {
  it('tracks a chat once, titled after the chat unless given a title', async () => {
    const chat = await chatWithRun(t, 'Fix the login page');
    const item = await track(chat.conversationId);
    expect(item).toMatchObject({
      conversationId: chat.conversationId,
      title: 'Fix the login page',
      status: 'open',
      column: 'done',
      source: 'user',
      sourceKey: null,
      closedAt: null,
    });
    await client()
      .send('post', '/api/spark-run/work-items', { conversationId: chat.conversationId })
      .expect(409);
    const other = await chatWithRun(t, 'Other');
    expect((await track(other.conversationId, '  PLAT-12  ')).title).toBe('PLAT-12');
  });

  it('refuses chats the chat list hides and bad requests', async () => {
    const crew = await chatWithRun(t, 'Crew');
    await t.db.query(`UPDATE conversations SET kind = 'crew' WHERE id = $1`, [crew.conversationId]);
    await client()
      .send('post', '/api/spark-run/work-items', { conversationId: crew.conversationId })
      .expect(404);
    await client()
      .send('post', '/api/spark-run/work-items', { conversationId: 'nope' })
      .expect(400);
    const chat = await chatWithRun(t, 'Chat');
    await client()
      .send('post', '/api/spark-run/work-items', {
        conversationId: chat.conversationId,
        title: 'x'.repeat(201),
      })
      .expect(400);
    const item = await track(chat.conversationId);
    await client().send('patch', `/api/spark-run/work-items/${item.id}`, {}).expect(400);
    await client()
      .send('patch', `/api/spark-run/work-items/${randomUUID()}`, { status: 'closed' })
      .expect(404);
  });

  it('keeps source keys unique per workspace and source', async () => {
    const insert = (conversationId: string) =>
      t.db.query(
        `INSERT INTO work_items (id, workspace_id, conversation_id, title, source, source_key)
         VALUES ($1, $2, $3, 'From intake', 'user', 'thread-1')`,
        [randomUUID(), t.workspaceId, conversationId],
      );
    await insert((await chatWithRun(t, 'First')).conversationId);
    await expect(insert((await chatWithRun(t, 'Second')).conversationId)).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('closes, reopens and renames with history merged with the chat runs', async () => {
    const chat = await chatWithRun(t, 'Ship it', 'failed');
    await keepFiles(t, chat.runId, ['a.ts']);
    await t.db.query(
      `UPDATE runs SET total_tokens = 50, cost_usd = 0.5, tool_call_count = 3 WHERE id = $1`,
      [chat.runId],
    );
    const item = await track(chat.conversationId);
    const second = await addRun(t, chat.conversationId, 'succeeded', 5);
    await t.db.query(`UPDATE runs SET total_tokens = 25, cost_usd = 0.25 WHERE id = $1`, [second]);

    const closed = (
      await client()
        .send('patch', `/api/spark-run/work-items/${item.id}`, { status: 'closed', title: 'Done' })
        .expect(200)
    ).body as WorkItem;
    expect(closed).toMatchObject({ status: 'closed', column: 'done', title: 'Done' });
    expect(closed.closedAt).not.toBeNull();
    const reopened = (
      await client()
        .send('patch', `/api/spark-run/work-items/${item.id}`, { status: 'open' })
        .expect(200)
    ).body as WorkItem;
    expect(reopened).toMatchObject({ status: 'open', closedAt: null, column: 'ready_for_review' });
    await client()
      .send('patch', `/api/spark-run/work-items/${item.id}`, { status: 'open' })
      .expect(200);

    const detail = (await client().get(`/api/spark-run/work-items/${item.id}`).expect(200))
      .body as WorkItemDetail;
    expect(detail.totals).toMatchObject({
      runs: 2,
      tokens: { total: 75 },
      costUsd: 0.75,
      toolCalls: 3,
      filesChanged: 1,
      pullRequestsOpened: 0,
    });
    const events = detail.history.flatMap((entry) =>
      entry.kind === 'work_event' ? [entry.event] : [],
    );
    expect(events).toEqual(['opened', 'title_changed', 'closed', 'reopened']);
    const finished = detail.history.flatMap((entry) =>
      entry.kind === 'run_finished' ? [[entry.runId, entry.status]] : [],
    );
    expect(finished).toEqual([
      [chat.runId, 'failed'],
      [second, 'ready_for_review'],
    ]);
    const times = detail.history.map((entry) => entry.at);
    expect(times).toEqual([...times].sort());
  });

  it('removes only the tracking on delete, and goes with its chat', async () => {
    const chat = await chatWithRun(t, 'Keep me');
    const item = await track(chat.conversationId);
    await client().send('delete', `/api/spark-run/work-items/${item.id}`).expect(204);
    await client().get(`/api/spark-run/work-items/${item.id}`).expect(404);
    const { rowCount } = await t.db.query('SELECT 1 FROM conversations WHERE id = $1', [
      chat.conversationId,
    ]);
    expect(rowCount).toBe(1);

    const again = await track(chat.conversationId);
    await t.db.query('DELETE FROM conversations WHERE id = $1', [chat.conversationId]);
    const left = await t.db.query(
      `SELECT (SELECT count(*) FROM work_items WHERE id = $1)::int AS items,
         (SELECT count(*) FROM work_events WHERE work_item_id = $1)::int AS events`,
      [again.id],
    );
    expect(left.rows[0]).toEqual({ items: 0, events: 0 });
  });

  it('writes an audit entry without the title on the latest finished run', async () => {
    const chat = await chatWithRun(t, 'Secret title');
    await track(chat.conversationId);
    const { rows } = await t.db.query<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM run_protocol_log WHERE run_id = $1 AND method = 'spark/spark_run'`,
      [chat.runId],
    );
    expect(rows.map((row) => row.payload)).toEqual([
      expect.objectContaining({ action: 'work_item', event: 'opened', by: 'user' }),
    ]);
    expect(JSON.stringify(rows)).not.toContain('Secret title');
  });
});

describe('board', () => {
  it('groups work items by column and lists recent untracked chats', async () => {
    const working = await chatWithRun(t, 'Working chat', 'running');
    const failing = await chatWithRun(t, 'Failing chat', 'failed');
    const recent = await chatWithRun(t, 'Recent chat');
    const old = await chatWithRun(t, 'Old chat');
    await t.db.query(`UPDATE runs SET created_at = now() - interval '8 days' WHERE id = $1`, [
      old.runId,
    ]);
    const held = await terminalChat(t, 'ready');
    await track(working.conversationId, 'Working item');
    await track(failing.conversationId, 'Failing item');
    await track(held, 'Held item');
    const closed = await chatWithRun(t, 'Closed chat', 'running');
    const closedItem = await track(closed.conversationId, 'Closed item');
    await client()
      .send('patch', `/api/spark-run/work-items/${closedItem.id}`, { status: 'closed' })
      .expect(200);

    const view = await board();
    expect(view.columns.map((entry) => entry.status)).toEqual([
      'needs_you',
      'working',
      'queued',
      'held',
      'ready_for_review',
      'done',
      'failed',
      'stopped',
    ]);
    expect(column(view, 'working')).toEqual(['Working item']);
    expect(column(view, 'failed')).toEqual(['Failing item']);
    expect(column(view, 'held')).toEqual(['Held item']);
    expect(column(view, 'done')).toEqual(['Closed item']);
    expect(view.noWorkItem.map((chat) => chat.chatTitle)).toEqual(['Recent chat']);
    expect(view.noWorkItem[0]?.latestRun?.id).toBe(recent.runId);
    expect(view.recentDays).toBe(7);
  });

  it('lists a tracked run as tracked in the run list', async () => {
    const chat = await chatWithRun(t, 'Tracked');
    await track(chat.conversationId);
    const list = (await client().get('/api/spark-run/runs?way=tracked').expect(200))
      .body as SparkRunListResponse;
    expect(list.runs.map((run) => run.id)).toEqual([chat.runId]);
    await client().get('/api/spark-run/runs?status=sleeping').expect(400);
    await client().get('/api/spark-run/runs?limit=101').expect(400);
    await client().get('/api/spark-run/runs?tag=nocolon').expect(400);
    await client().get('/api/spark-run/summary').expect(200);
  });
});

describe('chat tags', () => {
  it('replaces a chat user tags and refuses reserved, malformed or too many tags', async () => {
    const chat = await chatWithRun(t, 'Tagged');
    const path = `/api/conversations/${chat.conversationId}/tags`;
    const put = (tags: unknown) => client().send('put', path, { tags });

    const saved = (
      await put([
        { key: 'team', value: ' web ' },
        { key: 'area', value: 'auth' },
      ]).expect(200)
    ).body as ConversationTagsResponse;
    expect(saved.tags).toEqual([
      { key: 'area', value: 'auth' },
      { key: 'team', value: 'web' },
    ]);
    expect((await client().get(path).expect(200)).body).toEqual(saved);

    for (const key of ['provider', 'model', 'source', 'way', 'outcome', 'environment', 'spark']) {
      await put([{ key, value: 'x' }]).expect(400);
    }
    await put([{ key: 'Team', value: 'x' }]).expect(400);
    await put([{ key: 'team', value: '' }]).expect(400);
    await put([{ key: 'team', value: 'x'.repeat(65) }]).expect(400);
    await put([{ key: 'team', value: 'a\nb' }]).expect(400);
    await put([{ key: 'k'.repeat(33), value: 'x' }]).expect(400);
    await put([
      { key: 'team', value: 'a' },
      { key: 'team', value: 'b' },
    ]).expect(400);
    await put(Array.from({ length: 21 }, (_, index) => ({ key: `k${index}`, value: 'x' }))).expect(
      400,
    );
    expect((await client().get(path).expect(200)).body).toEqual(saved);

    await put([]).expect(200);
    expect((await client().get(path).expect(200)).body).toEqual({ tags: [] });
    await client().get(`/api/conversations/${randomUUID()}/tags`).expect(404);
  });

  it('goes with its chat', async () => {
    const chat = await chatWithRun(t, 'Tagged');
    await client()
      .send('put', `/api/conversations/${chat.conversationId}/tags`, {
        tags: [{ key: 'team', value: 'web' }],
      })
      .expect(200);
    await t.db.query('DELETE FROM conversations WHERE id = $1', [chat.conversationId]);
    const { rowCount } = await t.db.query('SELECT 1 FROM conversation_tags');
    expect(rowCount).toBe(0);
  });
});
