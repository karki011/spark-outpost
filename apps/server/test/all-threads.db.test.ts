import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AllThreadsResponse } from '@spark-outpost/contracts';
import { listAllThreads, type AllThreadsFilter } from '../src/persistence/all-threads.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { ranModelOn } from '../src/persistence/chat-models.ts';
import { threadRows } from '../src/persistence/threads.ts';
import { createTestApp, localClient } from './app-support.ts';
import { addPullRequest, addThread, turnIn } from './thread-fixtures.ts';
import { parentChat, projectAt } from './thread-plan-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let shop: { id: string; root: string };
let docs: { id: string; root: string };

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-all-threads-')));
  shop = await projectAt(t, scratch, 'shop');
  docs = await projectAt(t, scratch, 'docs');
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

async function chatIn(projectIds: string[], title: string): Promise<string> {
  const id = randomUUID();
  await createConversation(t.db, t.workspaceId, id, { projectIds });
  await t.db.query('UPDATE conversations SET title = $2 WHERE id = $1', [id, title]);
  return id;
}

const everything: AllThreadsFilter = { statuses: [], camp: null };
const titles = async (filter = everything) =>
  (await listAllThreads(t.db, t.workspaceId, filter)).map((row) => row.title).toSorted();

describe('Lookout', () => {
  it('lists open chats in every camp with their camp, status and pull request', async () => {
    const camp = await parentChat(t, shop);
    const api = await addThread(t, camp.id, 'API');
    await t.db.query(
      'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
      [api, shop.id],
    );
    await t.db.query('UPDATE threads SET started_at = now() WHERE conversation_id = $1', [api]);
    await turnIn(t, api, 'succeeded');
    await addPullRequest(t, api, 'open', 12);
    const guide = await chatIn([docs.id], 'Guide');
    await turnIn(t, guide, 'running');

    const rows = await listAllThreads(t.db, t.workspaceId, everything);

    expect(rows.map((row) => [row.title, row.camp.name, row.status])).toEqual(
      expect.arrayContaining([
        ['API', 'shop', 'ready_for_review'],
        ['Guide', 'docs', 'working'],
      ]),
    );
    const apiRow = rows.find((row) => row.id === api)!;
    expect(apiRow.pullRequest).toMatchObject({ number: 12, state: 'open' });
    expect(apiRow.startedBy).toEqual({ id: camp.id, title: expect.any(String) });
    expect(rows.find((row) => row.id === guide)!.startedBy).toBeNull();
  });

  it('lists the camp conversation, and leaves out archived chats and chats with no camp', async () => {
    const camp = await parentChat(t, shop);
    await turnIn(t, camp.id, 'succeeded');
    const archived = await chatIn([shop.id], 'Old');
    await turnIn(t, archived, 'succeeded');
    await t.db.query('UPDATE conversations SET archived_at = now() WHERE id = $1', [archived]);
    const loose = await chatIn([], 'Loose');
    await turnIn(t, loose, 'succeeded');
    const kept = await chatIn([shop.id], 'Kept');
    await turnIn(t, kept, 'failed');

    expect(await titles()).toEqual(['Checkout rework', 'Kept']);
  });

  it('leaves out a camp whose only chat holds a workflow run', async () => {
    const hidden = await chatIn([shop.id], 'Background review');
    await turnIn(t, hidden, 'running');
    await t.db.query('UPDATE conversations SET run_chat = true WHERE id = $1', [hidden]);
    expect(await titles()).toEqual([]);
  });

  it('filters by status and by the chat’s first camp only', async () => {
    const working = await chatIn([shop.id], 'Working');
    await turnIn(t, working, 'running');
    const failed = await chatIn([docs.id, shop.id], 'Failed');
    await turnIn(t, failed, 'failed');

    expect(await titles({ statuses: ['needs_you'], camp: null })).toEqual(['Failed']);
    expect(await titles({ statuses: ['working', 'needs_you'], camp: null })).toEqual([
      'Failed',
      'Working',
    ]);
    expect(await titles({ statuses: [], camp: shop.id })).toEqual(['Working']);
    expect(await titles({ statuses: [], camp: docs.id })).toEqual(['Failed']);
  });

  it('names the model each chat last ran on, which the agent default and an unset model show', async () => {
    const onDefault = await chatIn([shop.id], 'On default');
    const run = await turnIn(t, onDefault, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'claude', model = 'default', used_model = $2 WHERE id = $1`,
      [run, 'claude-opus-5-5'],
    );
    const picked = await chatIn([shop.id], 'Picked');
    const pickedRun = await turnIn(t, picked, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'claude', model = 'sonnet', used_model = 'claude-sonnet-5' WHERE id = $1`,
      [pickedRun],
    );
    const unreported = await chatIn([shop.id], 'Unreported');
    const unreportedRun = await turnIn(t, unreported, 'succeeded');
    await t.db.query(`UPDATE runs SET model = 'default', used_model = 'default' WHERE id = $1`, [
      unreportedRun,
    ]);

    const elsewhere = await chatIn([shop.id], 'Ran on another agent');
    const elsewhereRun = await turnIn(t, elsewhere, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'codex', model = 'default', used_model = 'gpt-5.5' WHERE id = $1`,
      [elsewhereRun],
    );

    const repicked = await chatIn([shop.id], 'Back on default');
    const firstRun = await turnIn(t, repicked, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'claude', model = 'default', used_model = 'claude-opus-5-5' WHERE id = $1`,
      [firstRun],
    );
    const repickedRun = await turnIn(t, repicked, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'claude', model = 'sonnet', used_model = 'claude-sonnet-5' WHERE id = $1`,
      [repickedRun],
    );
    await t.db.query(
      `UPDATE conversations SET overrides = '{"claude":{"model":"default"}}'::jsonb WHERE id = $1`,
      [repicked],
    );

    const rows = await listAllThreads(t.db, t.workspaceId, everything);
    const ran = (id: string) => rows.find((row) => row.id === id)!.ranModel;

    expect(rows.find((row) => row.id === repicked)!.model).toBeNull();
    expect(ran(repicked)).toBe('claude-opus-5-5');
    await t.db.query(
      `UPDATE conversations SET overrides = '{"claude":{"model":"sonnet"}}'::jsonb WHERE id = $1`,
      [repicked],
    );
    const nowPicked = (await listAllThreads(t.db, t.workspaceId, everything)).find(
      (row) => row.id === repicked,
    )!;
    expect(nowPicked).toMatchObject({ model: 'sonnet', ranModel: null });

    expect(rows.find((row) => row.id === elsewhere)!.provider).toBe('claude');
    expect(ran(elsewhere)).toBeNull();
    expect(ran(onDefault)).toBe('claude-opus-5-5');
    expect(ran(picked)).toBeNull();
    expect(ran(unreported)).toBeNull();
  });

  it('never names one custom agent’s model for another', () => {
    const ran = [{ provider: 'acp', acpAgentId: 'agent-y', chatAgentId: null, model: 'y-large' }];
    const acp = { provider: 'acp', model: null };
    expect(ranModelOn(ran, { ...acp, acpAgentId: 'agent-x' })).toBeNull();
    expect(ranModelOn(ran, { ...acp, acpAgentId: 'agent-y' })).toBe('y-large');
    const claude = [{ ...ran[0]!, provider: 'claude', acpAgentId: null }];
    expect(ranModelOn(claude, { provider: 'claude', model: 'default' })).toBe('y-large');
    expect(ranModelOn(claude, { provider: 'claude', model: 'sonnet' })).toBeNull();
  });

  it('names the agent’s own last Default model after a switch to another agent and back', async () => {
    const chat = await chatIn([shop.id], 'Switched agents');
    const onClaude = await turnIn(t, chat, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'claude', model = 'default', used_model = 'claude-opus-5-5' WHERE id = $1`,
      [onClaude],
    );
    const onCodex = await turnIn(t, chat, 'succeeded');
    await t.db.query(
      `UPDATE runs SET provider = 'codex', model = 'default', used_model = 'gpt-5.5' WHERE id = $1`,
      [onCodex],
    );
    await t.db.query(
      `UPDATE conversations SET provider = 'claude', overrides = '{"claude":{"model":"default"}}'::jsonb WHERE id = $1`,
      [chat],
    );

    const rows = await listAllThreads(t.db, t.workspaceId, everything);
    expect(rows.find((row) => row.id === chat)).toMatchObject({
      provider: 'claude',
      ranModel: 'claude-opus-5-5',
    });
  });

  it('gives the Threads tab the same model as the Lookout, after the thread picks another', async () => {
    const camp = await parentChat(t, shop);
    const api = await addThread(t, camp.id, 'API');
    await t.db.query(
      'INSERT INTO conversation_projects (conversation_id, project_id, position) VALUES ($1, $2, 0)',
      [api, shop.id],
    );
    await t.db.query(
      `UPDATE conversations SET provider = 'claude', overrides = '{"claude":{"model":"haiku"}}'::jsonb WHERE id = $1`,
      [api],
    );

    const listed = (await listAllThreads(t.db, t.workspaceId, everything)).find(
      (row) => row.id === api,
    )!;
    const tab = (await threadRows(t.db, camp.id)).find((row) => row.id === api)!;

    expect(tab.agent).toEqual({
      provider: listed.provider,
      model: listed.model,
      ranModel: listed.ranModel,
    });
    expect(tab.agent.model).toBe('haiku');
  });

  it('is not limited by the chat list page', async () => {
    await t.db.query(
      `WITH made AS (
         INSERT INTO conversations (id, workspace_id, title, updated_at)
         SELECT gen_random_uuid(), $1, 'Chat ' || n, now() - n * interval '1 minute'
         FROM generate_series(1, 520) n RETURNING id
       ), linked AS (
         INSERT INTO conversation_projects (conversation_id, project_id, position)
         SELECT id, $2, 0 FROM made
       )
       INSERT INTO messages (id, conversation_id, role, content)
       SELECT gen_random_uuid(), id, 'user', 'Hello' FROM made`,
      [t.workspaceId, shop.id],
    );

    expect(await listAllThreads(t.db, t.workspaceId, everything)).toHaveLength(520);
  });
});

describe('GET /api/threads', () => {
  it('passes the filters through and refuses a status it does not know', async () => {
    const app = createTestApp(t);
    const working = await chatIn([shop.id], 'Working');
    await turnIn(t, working, 'running');
    const failed = await chatIn([docs.id], 'Failed');
    await turnIn(t, failed, 'failed');

    const response = await localClient(app)
      .get(`/api/threads?status=working,held&camp=${shop.id}`)
      .expect(200);
    expect((response.body as AllThreadsResponse).threads.map((row) => row.title)).toEqual([
      'Working',
    ]);

    await localClient(app).get('/api/threads?status=busy').expect(400);
    await localClient(app).get('/api/threads?camp=shop').expect(400);
  });
});
