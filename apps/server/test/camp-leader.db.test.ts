import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  REMOTE_SWITCH_DEFAULTS,
  modePosture,
  type Project,
  type Teammate,
} from '@spark-outpost/contracts';
import { openCampConversation } from '../src/persistence/camp-conversations.ts';
import { campLeaderBrief } from '../src/persistence/camp-leader.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { getConversationDetail, sendUserMessage } from '../src/persistence/conversations.ts';
import { remoteDecision } from '../src/remote/policy.ts';
import { sparkSession } from '../src/workflow/turn-facts.ts';
import type { RunInput } from '../src/workflow/run-input.ts';
import { createTestApp, localClient } from './app-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';
import { addThread } from './thread-fixtures.ts';
import { projectAt } from './thread-plan-fixtures.ts';

let t: TestDb;
let client: ReturnType<typeof localClient>;
let scratch: string;
let shop: { id: string; root: string };
let juniper: Teammate;

async function spark(body: Record<string, unknown>): Promise<Teammate> {
  const made = await client.send('post', '/api/teammates', body);
  expect(made.status).toBe(201);
  return made.body as Teammate;
}

beforeEach(async () => {
  t = await createTestDb();
  client = localClient(createTestApp(t));
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-leader-')));
  shop = await projectAt(t, scratch, 'shop');
  await connectCliProvider(t, 'claude');
  await connectCliProvider(t, 'codex');
  juniper = await spark({
    name: 'Juniper',
    role: 'Tech lead',
    provider: 'claude',
    model: 'opus',
    agentMode: 'plan',
    instructions: 'Split work into small threads.',
  });
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

function lead(teammateId: string | null, projectId = shop.id) {
  return client.send('put', `/api/projects/${projectId}/camp-leader`, { teammateId });
}

async function startedCamp(status: 'succeeded' | 'running' = 'succeeded') {
  const conversationId = await openCampConversation(t.db, t.workspaceId, shop.id);
  await updateChatSettings(t.db, conversationId, {
    provider: 'claude',
    model: 'sonnet',
    agentMode: 'acceptEdits',
    level: 'full-auto',
  });
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: randomUUID(), content: 'Plan the checkout work.' },
    { provider: 'claude', model: 'sonnet', agentMode: 'acceptEdits' },
  );
  await t.db.query('DELETE FROM jobs WHERE run_id = $1', [sent.run.id]);
  await t.db.query(
    `UPDATE runs SET status = $2, finished_at = CASE WHEN $2 = 'running' THEN NULL ELSE now() END
     WHERE id = $1`,
    [sent.run.id, status],
  );
  return { conversationId, runId: sent.run.id };
}

async function settingsOf(conversationId: string) {
  return (await getConversationDetail(t.db, conversationId))?.settings;
}

async function leaderNotes(conversationId: string) {
  const detail = await getConversationDetail(t.db, conversationId);
  return (detail?.topics ?? [])
    .filter((topic) => topic.kind !== 'topic' && topic.kind !== 'cleared')
    .map((topic) => [topic.kind, topic.name]);
}

async function chatRow(conversationId: string) {
  const { rows } = await t.db.query<{
    teammate: string | null;
    messages: number;
    projects: string[];
  }>(
    `SELECT c.teammate_id AS teammate,
       (SELECT count(*)::int FROM messages m WHERE m.conversation_id = c.id) AS messages,
       ARRAY(SELECT project_id::text FROM conversation_projects WHERE conversation_id = c.id)
         AS projects
     FROM conversations c WHERE c.id = $1`,
    [conversationId],
  );
  return rows[0]!;
}

async function runAgent(runId: string) {
  const { rows } = await t.db.query<{ provider: string; status: string; model: string | null }>(
    `SELECT provider, status, model FROM runs WHERE id = $1`,
    [runId],
  );
  return rows[0]!;
}

async function openSession(conversationId: string): Promise<string> {
  const sessionId = randomUUID();
  await t.db.query(
    `INSERT INTO provider_sessions
       (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash)
     VALUES ($1, $2, 'claude', 'chat:claude', $3, '/work', 'h')`,
    [randomUUID(), conversationId, sessionId],
  );
  return sessionId;
}

async function sessionOpen(sessionId: string): Promise<boolean> {
  const { rows } = await t.db.query<{ open: boolean }>(
    'SELECT closed_at IS NULL AS open FROM provider_sessions WHERE session_id = $1',
    [sessionId],
  );
  return rows[0]!.open;
}

async function leaderOf(projectId: string): Promise<string | null> {
  const listed = await client.get('/api/projects');
  const project = (listed.body as Project[]).find((entry) => entry.id === projectId);
  return project?.campLeaderTeammateId ?? null;
}

async function briefName(conversationId: string): Promise<string | null> {
  const input = {
    assistant: false,
    parentRunId: null,
    role: null,
    workspaceId: t.workspaceId,
    identity: { threadId: conversationId, runId: randomUUID() },
  } as unknown as RunInput;
  return (await sparkSession(t.db, input)).teammate?.name ?? null;
}

describe('a camp names a Spark as its leader', () => {
  it('stores the leader on the camp and returns it with the camp', async () => {
    expect(await leaderOf(shop.id)).toBeNull();

    const saved = await lead(juniper.id);

    expect(saved.status).toBe(200);
    expect((saved.body as Project).campLeaderTeammateId).toBe(juniper.id);
    expect(await leaderOf(shop.id)).toBe(juniper.id);
  });

  it('is refused for a paired device whatever its switches', () => {
    const allOn = Object.fromEntries(
      Object.keys(REMOTE_SWITCH_DEFAULTS).map((name) => [name, true]),
    ) as typeof REMOTE_SWITCH_DEFAULTS;
    const decision = remoteDecision('PUT', `/api/projects/${shop.id}/camp-leader`, allOn);
    expect(decision.kind).toBe('refuse');
  });

  it('answers 404 for a camp or a Spark that does not exist', async () => {
    expect((await lead(randomUUID())).status).toBe(404);
    expect((await lead(juniper.id, randomUUID())).status).toBe(404);
    expect(await leaderOf(shop.id)).toBeNull();
  });

  it('leads a camp conversation that already has messages and keeps its camps and messages', async () => {
    const { conversationId } = await startedCamp();
    const before = await chatRow(conversationId);

    await lead(juniper.id);

    expect(await chatRow(conversationId)).toEqual(before);
    expect(before).toMatchObject({ teammate: null, messages: 1, projects: [shop.id] });
    expect(await settingsOf(conversationId)).toMatchObject({
      provider: 'claude',
      model: 'opus',
      agentMode: 'plan',
      level: 'full-auto',
    });
    expect(await leaderNotes(conversationId)).toEqual([['camp_leader', 'Juniper']]);
    expect(await briefName(conversationId)).toBe('Juniper');
  });

  it('keeps the open agent session, so the next turn resumes it', async () => {
    const { conversationId } = await startedCamp();
    const session = await openSession(conversationId);

    await lead(juniper.id);

    expect(await sessionOpen(session)).toBe(true);
  });

  it('does nothing when the same leader is assigned twice', async () => {
    const { conversationId } = await startedCamp();
    await lead(juniper.id);
    await updateChatSettings(t.db, conversationId, { model: 'haiku' });
    const session = await openSession(conversationId);

    const again = await lead(juniper.id);

    expect(again.status).toBe(200);
    expect((again.body as Project).campLeaderTeammateId).toBe(juniper.id);
    expect((await settingsOf(conversationId))?.model).toBe('haiku');
    expect(await leaderNotes(conversationId)).toEqual([['camp_leader', 'Juniper']]);
    expect(await sessionOpen(session)).toBe(true);
  });

  it('gives only the camp conversation the leader’s instructions, never its threads', async () => {
    const { conversationId } = await startedCamp();
    const thread = await addThread(t, conversationId, 'Checkout form');
    await lead(juniper.id);

    expect((await campLeaderBrief(t.db, conversationId))?.name).toBe('Juniper');
    expect(await briefName(thread)).toBeNull();
    expect((await chatRow(thread)).teammate).toBeNull();
  });

  it('applies the leader’s agent to a camp conversation opened after it was assigned', async () => {
    await lead(juniper.id);

    const conversationId = await openCampConversation(t.db, t.workspaceId, shop.id);

    expect(await settingsOf(conversationId)).toMatchObject({ model: 'opus', agentMode: 'plan' });
    expect(await leaderNotes(conversationId)).toEqual([]);
    expect(await briefName(conversationId)).toBe('Juniper');
  });

  it('keeps the chat’s own agent for a leader on Default', async () => {
    const { conversationId } = await startedCamp();
    const pip = await spark({ name: 'Pip', role: 'Reviewer' });

    await lead(pip.id);

    expect(await settingsOf(conversationId)).toMatchObject({
      provider: 'claude',
      model: 'sonnet',
      agentMode: 'acceptEdits',
    });
    expect(await briefName(conversationId)).toBe('Pip');
  });
});

describe('changing the leader while work is running', () => {
  it('leaves the running turn and a working thread as they are and changes the next turn', async () => {
    const { conversationId, runId } = await startedCamp('running');
    const thread = await addThread(t, conversationId, 'Checkout form');
    const threadRun = await sendUserMessage(
      t.db,
      thread,
      { id: randomUUID(), content: 'Build the form.' },
      { provider: 'claude', model: 'sonnet' },
    );
    await lead(juniper.id);
    const pip = await spark({ name: 'Pip', provider: 'claude', model: 'haiku' });

    await lead(pip.id);

    expect(await runAgent(runId)).toEqual({
      provider: 'claude',
      status: 'running',
      model: 'sonnet',
    });
    expect(await runAgent(threadRun.run.id)).toMatchObject({ provider: 'claude', model: 'sonnet' });
    expect((await settingsOf(thread))?.provider).not.toBe(null);
    expect(await settingsOf(conversationId)).toMatchObject({ model: 'haiku', agentMode: 'plan' });
    expect(await leaderNotes(conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['camp_leader', 'Pip'],
    ]);
    expect(await briefName(conversationId)).toBe('Pip');
  });

  it('moves the next turn to a leader on another agent, with a mode no higher than the chat had', async () => {
    const { conversationId, runId } = await startedCamp('running');
    const session = await openSession(conversationId);
    const cedar = await spark({ name: 'Cedar', provider: 'codex' });

    await lead(cedar.id);

    expect(await runAgent(runId)).toEqual({
      provider: 'claude',
      status: 'running',
      model: 'sonnet',
    });
    expect(await sessionOpen(session)).toBe(true);
    const next = await settingsOf(conversationId);
    expect(next).toMatchObject({ provider: 'codex', level: 'full-auto' });
    expect(modePosture('codex', next!.agentMode)).toBe(modePosture('claude', 'acceptEdits'));
    expect(await chatRow(conversationId)).toMatchObject({ messages: 1, projects: [shop.id] });
  });

  it('keeps the chat’s agent when the leader’s agent is not connected', async () => {
    const { conversationId } = await startedCamp();
    const cedar = await spark({ name: 'Cedar', provider: 'codex' });
    await t.db.query(
      `UPDATE provider_connections SET disconnected_at = now()
       WHERE workspace_id = $1 AND provider = 'codex'`,
      [t.workspaceId],
    );

    const saved = await lead(cedar.id);

    expect(saved.status).toBe(200);
    expect((await settingsOf(conversationId))?.provider).toBe('claude');
    expect(await briefName(conversationId)).toBe('Cedar');
  });
});

describe('a leader that changes or goes away', () => {
  it('follows a later change to the leader’s model, but not while a turn runs', async () => {
    const idle = await startedCamp();
    await lead(juniper.id);
    const depot = await projectAt(t, scratch, 'depot');
    const busy = await openCampConversation(t.db, t.workspaceId, depot.id);
    await lead(juniper.id, depot.id);
    const sent = await sendUserMessage(
      t.db,
      busy,
      { id: randomUUID(), content: 'Go on.' },
      { provider: 'claude', model: 'opus' },
    );
    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [sent.run.id]);

    await client.send('patch', `/api/teammates/${juniper.id}`, { model: 'sonnet' });

    expect((await settingsOf(idle.conversationId))?.model).toBe('sonnet');
    expect((await settingsOf(busy))?.model).toBe('opus');
    expect(await leaderNotes(idle.conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['spark_settings', 'Juniper'],
    ]);
  });

  it('clears the leader and says so in the camp conversation', async () => {
    const { conversationId } = await startedCamp();
    await lead(juniper.id);

    const cleared = await lead(null);

    expect((cleared.body as Project).campLeaderTeammateId).toBeNull();
    expect(await briefName(conversationId)).toBeNull();
    expect(await settingsOf(conversationId)).toMatchObject({ model: 'opus', agentMode: 'plan' });
    expect(await leaderNotes(conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['camp_leader_cleared', 'Juniper'],
    ]);
  });

  it('clears the leader when its Spark is deleted and says so in the camp conversation', async () => {
    const { conversationId } = await startedCamp();
    await lead(juniper.id);

    const deleted = await client.send('delete', `/api/teammates/${juniper.id}`);

    expect(deleted.status).toBe(204);
    expect(await leaderOf(shop.id)).toBeNull();
    expect(await briefName(conversationId)).toBeNull();
    expect(await chatRow(conversationId)).toMatchObject({ messages: 1, projects: [shop.id] });
    expect(await leaderNotes(conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['camp_leader_deleted', 'Juniper'],
    ]);
  });

  it('survives a restart: the leader, its instructions and the chat’s agent are read from the database', async () => {
    const { conversationId } = await startedCamp();
    await lead(juniper.id);

    const restarted = localClient(createTestApp(t));
    const listed = await restarted.get('/api/projects');

    expect((listed.body as Project[])[0]?.campLeaderTeammateId).toBe(juniper.id);
    expect(await briefName(conversationId)).toBe('Juniper');
    expect((await settingsOf(conversationId))?.model).toBe('opus');
  });
});

describe('a camp with no leader', () => {
  it('runs its camp conversation with no Spark instructions and its own settings', async () => {
    const { conversationId } = await startedCamp();

    expect(await campLeaderBrief(t.db, conversationId)).toBeNull();
    expect(await briefName(conversationId)).toBeNull();
    expect(await settingsOf(conversationId)).toMatchObject({
      provider: 'claude',
      model: 'sonnet',
      agentMode: 'acceptEdits',
    });
    expect(await leaderNotes(conversationId)).toEqual([]);
  });

  it('still uses a Spark the chat was linked to with Talk to', async () => {
    const conversationId = randomUUID();
    await client.send('put', `/api/conversations/${conversationId}/teammate`, {
      teammateId: juniper.id,
    });

    expect(await briefName(conversationId)).toBe('Juniper');
  });
});
