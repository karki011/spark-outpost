import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { decideApproval } from '../src/persistence/approvals.ts';
import { retrySparkAction } from '../src/persistence/spark-results.ts';
import { cardRefusalFor } from '../src/spark-mcp/actions/ask-spark-limits.ts';
import {
  answerCard,
  confirmCard,
  pendingCard,
  recordedHooks,
  startSparkTools,
  type SparkToolsHarness,
} from './spark-mcp-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let tools: SparkToolsHarness;
let chat: string;
beforeEach(async () => {
  t = await createTestDb();
  const { conversationId, runId } = await startChat(t, 'Write a tag');
  chat = conversationId;
  await t.db.query("UPDATE runs SET provider='claude', used_mode='bypassPermissions' WHERE id=$1", [
    runId,
  ]);
  tools = await startSparkTools(t, { conversationId, runId, actions: recordedHooks().hooks });
});
afterEach(async () => {
  await tools.close();
  await t.cleanup();
});
async function request(sql: string) {
  const result = await tools.call('spark_db_write', { sql });
  expect(result.json()).toMatchObject({ outcome: 'waiting_for_user' });
  const card = await pendingCard(t);
  expect(card.payload.sparkAction).toMatchObject({ action: 'db_write', sql });
  return card;
}
const tags = async () => (await t.db.query('SELECT key,value FROM conversation_tags')).rows;
it('requires individual user approvals in Bypass for tag inserts, updates and deletes', async () => {
  const sql = `INSERT INTO conversation_tags (conversation_id,key,value) VALUES ('${chat}','qa','first')`;
  const card = await request(sql);
  expect(await tags()).toEqual([]);
  expect((await cardRefusalFor(t.db, t.workspaceId, card.id)).refusal).toContain('Only the user');
  await expect(
    decideApproval(t.db, t.workspaceId, card.id, { optionId: 'confirm', scope: 'once' }),
  ).rejects.toThrow('permission card');
  await answerCard(t, 'decline');
  expect(await tags()).toEqual([]);
  const next = await request(sql);
  expect(next.id).not.toBe(card.id);
  expect((await confirmCard(t, { payloadHash: next.payloadHash })).payload.sparkResult?.state).toBe(
    'done',
  );
  expect(await tags()).toEqual([{ key: 'qa', value: 'first' }]);
  const where = `WHERE conversation_id='${chat}' AND key='qa'`;
  const update = await request(`UPDATE conversation_tags SET value='second' ${where}`);
  await expect(
    decideApproval(t.db, t.workspaceId, update.id, {
      optionId: 'confirm',
      scope: 'once',
      payloadHash: next.payloadHash,
    }),
  ).rejects.toThrow('changed');
  await confirmCard(t, { payloadHash: update.payloadHash });
  expect(await tags()).toEqual([{ key: 'qa', value: 'second' }]);
  const del = await request('DELETE FROM conversation_tags ' + where);
  expect(del.payload.sparkAction).toMatchObject({ rows: [{ before: 'second', after: null }] });
  await confirmCard(t, { payloadHash: del.payloadHash });
  expect(await tags()).toEqual([]);
});
it('rejects a stale batch atomically and refuses retries on the same card', async () => {
  const second = await startChat(t, 'Second');
  const sql = `UPDATE chats SET title='Renamed' WHERE id IN ('${chat}', '${second.conversationId}')`;
  const first = await request(sql);
  expect(first.payload.sparkAction).toMatchObject({
    rows: [{ after: 'Renamed' }, { after: 'Renamed' }],
  });
  await t.db.query("UPDATE conversations SET title='Edited' WHERE id=$1", [second.conversationId]);
  const result = await confirmCard(t, { payloadHash: first.payloadHash });
  expect(result.payload.sparkResult?.state).toBe('failed');
  await expect(retrySparkAction(t.db, t.workspaceId, first.id)).rejects.toThrow();
  const count = async () =>
    (await t.db.query("SELECT id FROM conversations WHERE title='Renamed'")).rowCount;
  expect(await count()).toBe(0);
  const fresh = await request(sql);
  expect(fresh.payloadHash).not.toBe(first.payloadHash);
  await confirmCard(t, { payloadHash: fresh.payloadHash });
  expect(await count()).toBe(2);
});
it('rejects foreign, unbounded, protected or compound writes before proposing', async () => {
  const other = await startChat(t, 'Other');
  const workspace = randomUUID();
  await t.db.query("INSERT INTO workspaces(id,slug,name) VALUES($1,'other','Other')", [workspace]);
  await t.db.query('UPDATE conversations SET workspace_id=$1 WHERE id=$2', [
    workspace,
    other.conversationId,
  ]);
  for (const sql of [
    `UPDATE chats SET title='x' WHERE id='${other.conversationId}'`,
    'DELETE FROM chats',
    'UPDATE chats SET title=now()',
    `UPDATE approvals SET status='allowed' WHERE id='${chat}'`,
    `UPDATE chats SET title='x' WHERE id='${chat}'; DELETE FROM messages`,
    `UPDATE chats SET title='x' WHERE id IN ('${chat}','${randomUUID()}')`,
    `INSERT INTO conversation_tags (conversation_id,key,value) VALUES ('${chat}','provider','x')`,
    `DELETE FROM conversation_tags WHERE conversation_id='${chat}'`,
  ])
    expect((await tools.call('spark_db_write', { sql })).isError, sql).toBe(true);
  expect((await t.db.query('SELECT id FROM approvals')).rowCount).toBe(0);
});
