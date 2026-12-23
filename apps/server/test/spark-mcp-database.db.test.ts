import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { startSparkTools, type SparkToolsHarness } from './spark-mcp-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let tools: SparkToolsHarness;
beforeEach(async () => {
  t = await createTestDb();
  tools = await startSparkTools(t, { readOnly: true });
});
afterEach(async () => {
  await tools.close();
  await t.cleanup();
});

const query = (sql: string) => tools.call('spark_db_query', { sql });

it('joins archived and current chats for this workspace only', async () => {
  const current = await startChat(t, 'Private text');
  const past = await startChat(t, 'Private text');
  const other = await startChat(t, 'Other workspace');
  const workspace = randomUUID();
  await t.db.query("INSERT INTO workspaces (id,slug,name) VALUES ($1,'other','Other')", [
    workspace,
  ]);
  await t.db.query('UPDATE conversations SET workspace_id=$1 WHERE id=$2', [
    workspace,
    other.conversationId,
  ]);
  await t.db.query('UPDATE conversations SET archived_at=now() WHERE id=$1', [past.conversationId]);
  await t.db.query("UPDATE runs SET cost_usd=2,status='failed' WHERE id=$1", [past.runId]);
  const schema = await tools.call('spark_db_schema');
  expect(schema.json()).toMatchObject({ tables: { runs: expect.stringContaining('chat_id') } });
  const result = await query(
    "SELECT r.provider, count(*) AS n, sum(r.cost_usd) AS cost FROM chats c JOIN runs r ON r.chat_id=c.id WHERE r.status='failed' AND c.archived_at IS NOT NULL GROUP BY r.provider ORDER BY n DESC",
  );
  expect(result.json()).toMatchObject({
    columns: ['provider', 'n', 'cost'],
    rows: [['fake', '1', expect.stringMatching(/^2(\.0+)?$/)]],
  });
  const messages = await query('select * from messages order by created_at');
  expect(messages.text).not.toContain('Private text');
  expect(messages.text).not.toContain(other.conversationId);
  expect(messages.text).toContain(current.conversationId);
  expect(messages.text).toContain(past.conversationId);
  expect((await query('select count(*) from runs')).json()).toMatchObject({ rows: [['2']] });
  expect((await query('SELECT * FROM approvals')).json()).toMatchObject({ rows: [] });
});

it('rejects writes, unsafe functions, hidden columns and non-audit tables', async () => {
  await startChat(t, 'private');
  for (const sql of [
    'UPDATE chats SET archived_at = now()',
    "INSERT INTO messages (role) VALUES ('user')",
    'DELETE FROM chats',
    'SELECT * FROM runs; DELETE FROM runs',
    'SELECT * FROM public.runs',
    'SELECT content FROM messages',
    'SELECT * FROM profiles',
    'SELECT * FROM pg_catalog.pg_class',
    'SELECT * FROM runs FOR UPDATE',
    'SELECT pg_sleep(1) FROM runs',
    'SELECT pg_catalog.count(*) FROM chats',
    'SELECT (SELECT content FROM messages) FROM chats',
    'WITH x AS (DELETE FROM runs RETURNING *) SELECT * FROM x',
    'SELECT * FROM chats JOIN profiles ON true',
    'SELECT * FROM chats WHERE id::text = current_user',
    'SELECT * FROM chats WHERE id = $1',
  ])
    expect((await query(sql)).isError, sql).toBe(true);
  expect((await query('SELECT count(*) FROM chats')).json()).toMatchObject({ rows: [['1']] });
});

it('keeps the query tool read-only even in Bypass', async () => {
  await tools.close();
  const chat = await startChat(t, 'Audit every chat');
  await t.db.query(
    "UPDATE runs SET provider='claude', agent_mode='bypassPermissions' WHERE id=$1",
    [chat.runId],
  );
  tools = await startSparkTools(t, { conversationId: chat.conversationId, runId: chat.runId });
  const write = await query('UPDATE chats SET archived_at=now()');
  expect(write.isError).toBe(true);
  expect((await query('SELECT archived_at FROM chats')).json()).toMatchObject({ rows: [[null]] });
});

it('bounds responses and handles a blocked read without retaining transaction settings', async () => {
  await t.db.query(
    `WITH created AS (
 INSERT INTO conversations (id,workspace_id,title) SELECT gen_random_uuid(),$1,'test' FROM generate_series(1,51) RETURNING id)
 INSERT INTO messages (id,conversation_id,role,content) SELECT gen_random_uuid(),id,'user','test' FROM created`,
    [t.workspaceId],
  );
  const first = await query('SELECT id FROM chats ORDER BY id LIMIT 500');
  expect(first.json()).toMatchObject({ nextOffset: 50 });
  expect(first.json<{ rows: unknown[] }>().rows).toHaveLength(50);
  const last = await query('SELECT id FROM chats ORDER BY id OFFSET 50');
  expect(last.json<{ rows: unknown[] }>().rows).toHaveLength(1);
  const locker = await t.db.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('LOCK TABLE approvals IN ACCESS EXCLUSIVE MODE');
    const blocked = await query('SELECT count(*) FROM approvals');
    expect(blocked.text).toContain('timed out');
  } finally {
    await locker.query('ROLLBACK');
    locker.release();
  }
  expect((await query('SELECT count(*) FROM approvals')).json()).toMatchObject({ rows: [['0']] });
});

it('returns ISO strings for timestamp columns and computed dates and preserves nulls', async () => {
  const chat = await startChat(t, 'Date audit');
  const instant = '2026-10-28T12:34:56.789Z';
  await t.db.query('UPDATE conversations SET created_at=$1 WHERE id=$2', [
    instant,
    chat.conversationId,
  ]);
  const result = await query(
    "SELECT created_at, date_trunc('second', created_at), archived_at FROM chats",
  );
  expect(result.json()).toMatchObject({ rows: [[instant, '2026-10-28T12:34:56.000Z', null]] });
});
