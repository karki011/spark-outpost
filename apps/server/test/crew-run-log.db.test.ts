import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AttentionList,
  ConversationSummary,
  WorkflowRun,
  WorkflowRunKind,
  WorkflowRunLog,
  WorkflowRunSource,
} from '@spark-outpost/contracts';
import { listRunLog } from '../src/crew-flows/run-log.ts';
import { finishWorkflowRun, insertWorkflowRun } from '../src/crew-flows/run-records.ts';
import { ROUTE_RULES } from '../src/remote/route-rules.ts';
import { archiveInactive } from '../src/workflow/archive-inactive.ts';
import { createTestApp, localClient } from './app-support.ts';
import { newSpark, step, useWorkflowsDir } from './crew-workflow-support.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
let client: ReturnType<typeof localClient>;
let dropWorkflows: () => Promise<void>;
let sparkId: string;

beforeEach(async () => {
  t = await createTestDb();
  dropWorkflows = await useWorkflowsDir();
  client = localClient(createTestApp(t, { fixedRunProvider: 'fake' }));
  sparkId = (await newSpark(t, 'Pip')).id;
});

afterEach(async () => {
  await t.cleanup();
  await dropWorkflows();
});

async function savedFlow(id: string, name: string): Promise<void> {
  const workflow = { id, name, steps: [step('only', sparkId)] };
  await client.send('put', `/api/workflows/${id}`, { workflow, baseHash: null }).expect(200);
}

async function started(id: string, body: Record<string, unknown> = {}): Promise<WorkflowRun> {
  return (await client.send('post', `/api/workflows/${id}/runs`, body).expect(201))
    .body as WorkflowRun;
}

async function recorded(
  conversationId: string,
  source: WorkflowRunSource,
  kind: WorkflowRunKind = 'run',
): Promise<string> {
  const id = randomUUID();
  await insertWorkflowRun(t.db, {
    id,
    workspaceId: t.workspaceId,
    workflow: { id: 'release-check', name: 'Release check', steps: [step('only', sparkId)] },
    kind,
    source,
    conversationId,
    runId: null,
    message: '',
    continues: false,
  });
  return id;
}

async function startedAgo(id: string, minutes: number): Promise<void> {
  await t.db.query(
    `UPDATE workflow_runs SET started_at = now() - make_interval(mins => $2) WHERE id = $1`,
    [id, minutes],
  );
}

async function log(query = ''): Promise<WorkflowRunLog> {
  return (await client.get(`/api/workflow-runs${query}`).expect(200)).body as WorkflowRunLog;
}

async function chats(): Promise<ConversationSummary[]> {
  return (await client.get('/api/conversations').expect(200)).body as ConversationSummary[];
}

async function attentionItems() {
  return ((await client.get('/api/attention').expect(200)).body as AttentionList).items;
}

describe('the run log', () => {
  it('lists runs from every source newest first with their chat, without test and review runs', async () => {
    const { conversationId } = await startChat(t, 'Ship the fix');
    await t.db.query(`UPDATE conversations SET title = 'Fix login' WHERE id = $1`, [
      conversationId,
    ]);
    const sources: WorkflowRunSource[] = [
      'manual',
      'mention',
      'schedule',
      'catch_up',
      'trigger',
      'agent',
      'github_page',
    ];
    const ids: string[] = [];
    for (const [index, source] of sources.entries()) {
      const id = await recorded(conversationId, source);
      await startedAgo(id, index);
      ids.push(id);
    }
    await recorded(conversationId, 'manual', 'test');
    await recorded(conversationId, 'github_auto', 'review');

    const listed = await log();

    expect(listed.rows.map((row) => row.run.id)).toEqual(ids);
    expect(listed.rows.map((row) => row.run.source)).toEqual(sources);
    expect(listed.rows.every((row) => row.chatTitle === 'Fix login')).toBe(true);
    expect(listed.next).toBeNull();
  });

  it('filters by workflow and by state', async () => {
    await savedFlow('release-check', 'Release check');
    await savedFlow('nightly', 'Nightly');
    const release = await started('release-check');
    const nightly = await started('nightly');
    await finishWorkflowRun(t.db, nightly.id, 'failed', null);

    expect((await log('?workflow=nightly')).rows.map((row) => row.run.id)).toEqual([nightly.id]);
    expect((await log('?status=running')).rows.map((row) => row.run.id)).toEqual([release.id]);
    expect((await log('?status=failed&workflow=release-check')).rows).toEqual([]);
    await client.get('/api/workflow-runs?status=sideways').expect(400);
    await client.get('/api/workflow-runs?before=nope').expect(400);
  });

  it('pages with the last row of the page before', async () => {
    const { conversationId } = await startChat(t, 'Ship the fix');
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const id = await recorded(conversationId, 'trigger');
      await startedAgo(id, index);
      ids.push(id);
    }

    const first = await listRunLog(t.db, t.workspaceId, {}, 2);
    const second = await listRunLog(t.db, t.workspaceId, { before: first.next! }, 2);
    const last = await listRunLog(t.db, t.workspaceId, { before: second.next! }, 2);

    expect(first.rows.map((row) => row.run.id)).toEqual(ids.slice(0, 2));
    expect(second.rows.map((row) => row.run.id)).toEqual(ids.slice(2, 4));
    expect(last.rows.map((row) => row.run.id)).toEqual(ids.slice(4));
    expect(last.next).toBeNull();
    expect((await log(`?before=${randomUUID()}`)).rows).toEqual([]);
  });

  it('keeps the run when its chat is deleted', async () => {
    const { conversationId } = await startChat(t, 'Ship the fix');
    const id = await recorded(conversationId, 'mention');
    await t.db.query('DELETE FROM conversations WHERE id = $1', [conversationId]);

    const [row] = (await log()).rows;

    expect(row).toMatchObject({ run: { id, conversationId: null }, chatTitle: null });
  });

  it('is readable from a paired device', () => {
    expect(ROUTE_RULES.get('GET /api/workflow-runs')).toBe('always');
  });
});

describe('a chat made for a workflow run', () => {
  it('is marked as a run chat, and a run in an existing chat leaves that chat alone', async () => {
    await savedFlow('release-check', 'Release check');
    const { conversationId } = await startChat(t, 'Ship the fix');
    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE conversation_id = $1`, [
      conversationId,
    ]);

    const own = await started('release-check');
    const inChat = await started('release-check', { conversationId });

    const listed = await chats();
    expect(listed.find((chat) => chat.id === own.conversationId)).toMatchObject({
      title: 'Release check',
      runChat: true,
    });
    expect(listed.find((chat) => chat.id === conversationId)?.runChat).toBeUndefined();
    expect(inChat.conversationId).toBe(conversationId);
  });

  it('still raises attention for a waiting card and for a failed turn', async () => {
    await savedFlow('release-check', 'Release check');
    const run = await started('release-check');
    const cardId = randomUUID();
    await t.db.query(
      `UPDATE runs SET status = 'awaiting_approval', started_at = now() WHERE id = $1`,
      [run.runId],
    );
    await t.db.query(
      `INSERT INTO approvals (id, run_id, tool_call_id, kind, title, payload, payload_hash,
         options, status)
       VALUES ($1, $2, $3, 'execute', 'Run tests', '{"command":"pnpm test"}', 'sha256:run', '[]',
         'pending')`,
      [cardId, run.runId, `call-${cardId}`],
    );

    expect(
      (await attentionItems()).find((item) => item.key === `approval:${cardId}`),
    ).toMatchObject({ blocking: true, conversationId: run.conversationId });
    expect((await chats()).find((chat) => chat.id === run.conversationId)?.needsInput).toBe(true);

    await t.db.query(`UPDATE approvals SET status = 'denied', decided_at = now() WHERE id = $1`, [
      cardId,
    ]);
    await t.db.query(
      `UPDATE runs SET status = 'failed', error = 'Tests failed', finished_at = now()
       WHERE id = $1`,
      [run.runId],
    );

    expect(
      (await attentionItems()).find((item) => item.key === `run-failed:${run.runId}`),
    ).toMatchObject({ conversationId: run.conversationId });
  });

  it('is still archived when it goes quiet', async () => {
    await savedFlow('release-check', 'Release check');
    const run = await started('release-check');
    const chatId = run.conversationId!;
    await t.db.query(`DELETE FROM jobs WHERE run_id = $1`, [run.runId]);
    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE id = $1`, [run.runId]);
    const ago = `now() - make_interval(days => 3)`;
    await t.db.query(`UPDATE conversations SET created_at = ${ago} WHERE id = $1`, [chatId]);
    await t.db.query(`UPDATE messages SET created_at = ${ago} WHERE conversation_id = $1`, [
      chatId,
    ]);
    await t.db.query(
      `UPDATE runs SET created_at = ${ago}, started_at = ${ago}, finished_at = ${ago}
       WHERE conversation_id = $1`,
      [chatId],
    );
    await t.db.query(`UPDATE workflow_runs SET started_at = ${ago}, finished_at = ${ago}`);

    expect(await archiveInactive(t.db, t.workspaceId)).toEqual([chatId]);
  });

  it('is found by the migration among chats made before the mark existed', async () => {
    await savedFlow('release-check', 'Release check');
    const { conversationId } = await startChat(t, 'Ship the fix');
    await t.db.query(`UPDATE runs SET status = 'succeeded' WHERE conversation_id = $1`, [
      conversationId,
    ]);
    const own = await started('release-check');
    const pinned = await started('release-check');
    await started('release-check', { conversationId });
    await recorded(conversationId, 'mention');
    await t.db.query(`UPDATE conversations SET pinned_at = now() WHERE id = $1`, [
      pinned.conversationId,
    ]);
    await t.db.query('UPDATE conversations SET run_chat = false');
    const migration = await readFile(
      new URL('../migrations/0342_run_chats.sql', import.meta.url),
      'utf8',
    );

    await t.db.query(migration.split(';')[1]!);

    const { rows } = await t.db.query<{ id: string }>(
      'SELECT id FROM conversations WHERE run_chat',
    );
    expect(rows.map((row) => row.id)).toEqual([own.conversationId]);
  });
});
