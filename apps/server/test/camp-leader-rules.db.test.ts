import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Project, RemovedProject, Teammate } from '@spark-outpost/contracts';
import { openCampConversation } from '../src/persistence/camp-conversations.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { getConversationDetail, sendUserMessage } from '../src/persistence/conversations.ts';
import { createTestApp, localClient } from './app-support.ts';
import { pairDevice, remoteClient, turnRemoteOn } from './remote-support.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';
import { projectAt } from './thread-plan-fixtures.ts';

let t: TestDb;
let app: ReturnType<typeof createTestApp>;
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
  app = createTestApp(t);
  client = localClient(app);
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-leader-rules-')));
  shop = await projectAt(t, scratch, 'shop');
  await connectCliProvider(t, 'claude');
  await connectCliProvider(t, 'codex');
  juniper = await spark({
    name: 'Juniper',
    provider: 'claude',
    model: 'opus',
    effort: 'high',
    agentMode: 'plan',
  });
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

function lead(teammateId: string | null, projectId = shop.id) {
  return client.send('put', `/api/projects/${projectId}/camp-leader`, { teammateId });
}

function edit(teammateId: string, update: Record<string, unknown>) {
  return client.send('patch', `/api/teammates/${teammateId}`, update);
}

async function startedCamp(level: 'hands-off' | 'full-auto' = 'full-auto') {
  const conversationId = await openCampConversation(t.db, t.workspaceId, shop.id);
  await updateChatSettings(t.db, conversationId, {
    provider: 'claude',
    model: 'sonnet',
    agentMode: 'acceptEdits',
    level,
  });
  const sent = await sendUserMessage(
    t.db,
    conversationId,
    { id: randomUUID(), content: 'Plan the checkout work.' },
    { provider: 'claude', model: 'sonnet', agentMode: 'acceptEdits' },
  );
  await t.db.query('DELETE FROM jobs WHERE run_id = $1', [sent.run.id]);
  await t.db.query(`UPDATE runs SET status = 'succeeded', finished_at = now() WHERE id = $1`, [
    sent.run.id,
  ]);
  return conversationId;
}

async function settingsOf(conversationId: string) {
  return (await getConversationDetail(t.db, conversationId))?.settings;
}

async function notes(conversationId: string) {
  const detail = await getConversationDetail(t.db, conversationId);
  return (detail?.topics ?? [])
    .filter((topic) => topic.kind !== 'topic' && topic.kind !== 'cleared')
    .map((topic) => [topic.kind, topic.name]);
}

async function leaderOf(projectId: string): Promise<string | null> {
  const listed = await client.get('/api/projects');
  const project = (listed.body as Project[]).find((entry) => entry.id === projectId);
  return project?.campLeaderTeammateId ?? null;
}

describe('a Spark linked to a led camp conversation', () => {
  it('leaves the leader’s model and mode when the linked Spark is edited', async () => {
    const dora = await spark({ name: 'Dora', provider: 'claude', model: 'sonnet' });
    const conversationId = await openCampConversation(t.db, t.workspaceId, shop.id);
    const linked = await client.send('put', `/api/conversations/${conversationId}/teammate`, {
      teammateId: dora.id,
    });
    expect(linked.status).toBe(200);
    const ordinary = randomUUID();
    await client.send('put', `/api/conversations/${ordinary}/teammate`, { teammateId: dora.id });
    await lead(juniper.id);

    await edit(dora.id, { agentMode: 'default' });

    expect(await settingsOf(conversationId)).toMatchObject({ model: 'opus', agentMode: 'plan' });
    expect(await settingsOf(ordinary)).toMatchObject({ model: 'sonnet', agentMode: 'default' });
  });

  it('follows its linked Spark again once the camp has no leader', async () => {
    const dora = await spark({ name: 'Dora', provider: 'claude', model: 'sonnet' });
    const conversationId = await openCampConversation(t.db, t.workspaceId, shop.id);
    await client.send('put', `/api/conversations/${conversationId}/teammate`, {
      teammateId: dora.id,
    });
    await lead(juniper.id);
    await lead(null);

    await edit(dora.id, { agentMode: 'default' });

    expect(await settingsOf(conversationId)).toMatchObject({
      model: 'sonnet',
      agentMode: 'default',
    });
  });
});

describe('autonomy under a leader', () => {
  it('stays hands-off when the leader moves the camp conversation to another agent', async () => {
    const conversationId = await startedCamp('hands-off');
    const cedar = await spark({ name: 'Cedar', provider: 'codex' });

    await lead(cedar.id);

    expect(await settingsOf(conversationId)).toMatchObject({
      provider: 'codex',
      level: 'hands-off',
    });
  });

  it('stays hands-off when a later edit moves the leader to another agent or to Default', async () => {
    const conversationId = await startedCamp('hands-off');
    await lead(juniper.id);

    await edit(juniper.id, { provider: 'codex', model: null, effort: null, agentMode: null });
    expect(await settingsOf(conversationId)).toMatchObject({
      provider: 'codex',
      level: 'hands-off',
    });

    await edit(juniper.id, { provider: null, model: null, effort: null, agentMode: null });
    expect((await settingsOf(conversationId))?.level).toBe('hands-off');
  });
});

describe('restoring a removed camp', () => {
  async function removed(): Promise<RemovedProject> {
    await lead(juniper.id);
    const gone = await client.send('delete', `/api/projects/${shop.id}`);
    expect(gone.status).toBe(200);
    return gone.body as RemovedProject;
  }

  it('ignores a leader a paired device sends in the snapshot', async () => {
    const cedar = await spark({ name: 'Cedar' });
    const snapshot = await removed();
    await turnRemoteOn(app);
    const phone = remoteClient(app, (await pairDevice(app)).cookie);

    const restored = await phone.send('post', '/api/projects/restore', {
      ...snapshot,
      project: { ...snapshot.project, campLeaderTeammateId: cedar.id },
    });

    expect(restored.status).toBe(201);
    expect(await leaderOf(shop.id)).toBeNull();
  });

  it('keeps the leader when the Mac restores it', async () => {
    const snapshot = await removed();

    await client.send('post', '/api/projects/restore', snapshot).expect(201);

    expect(await leaderOf(shop.id)).toBe(juniper.id);
  });
});

describe('later edits to a leader', () => {
  it('clears a model, effort and mode the leader no longer names', async () => {
    const conversationId = await startedCamp();
    await lead(juniper.id);
    const before = await settingsOf(conversationId);
    expect(before).toMatchObject({ model: 'opus', effort: 'high', agentMode: 'plan' });

    await edit(juniper.id, { model: null, effort: null, agentMode: null });

    const after = await settingsOf(conversationId);
    expect(after?.provider).toBe('claude');
    expect(after?.model).not.toBe('opus');
    expect(after?.agentMode).not.toBe('plan');
    expect(await notes(conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['spark_settings', 'Juniper'],
    ]);
  });

  it('resets the camp conversation when the leader goes back to Default', async () => {
    const conversationId = await startedCamp();
    await lead(juniper.id);

    await edit(juniper.id, { provider: null, model: null, effort: null, agentMode: null });

    const after = await settingsOf(conversationId);
    expect(after?.model).not.toBe('opus');
    expect(after?.agentMode).not.toBe('plan');
    expect(await notes(conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['spark_settings', 'Juniper'],
    ]);
  });

  it('adds no note when an edit changes nothing in the camp conversation', async () => {
    const conversationId = await startedCamp();
    await lead(juniper.id);

    await edit(juniper.id, { model: 'opus' });

    expect(await notes(conversationId)).toEqual([['camp_leader', 'Juniper']]);
  });
});

describe('races', () => {
  it('waits for a leader edit that is being saved, then leads with the saved model', async () => {
    const conversationId = await startedCamp();
    const editing = await t.db.connect();
    let assigned = false;
    try {
      await editing.query('BEGIN');
      await editing.query(`UPDATE teammates SET model = 'sonnet' WHERE id = $1`, [juniper.id]);
      const assignment = lead(juniper.id).then((response) => {
        assigned = true;
        return response;
      });
      await wait(400);
      expect(assigned).toBe(false);
      await editing.query('COMMIT');
      expect((await assignment).status).toBe(200);
    } finally {
      editing.release();
    }
    expect((await settingsOf(conversationId))?.model).toBe('sonnet');
  });

  it('leaves one deletion note when the leading Spark is deleted twice at once', async () => {
    const conversationId = await startedCamp();
    await lead(juniper.id);

    const answers = await Promise.all([
      client.send('delete', `/api/teammates/${juniper.id}`),
      client.send('delete', `/api/teammates/${juniper.id}`),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 404]);
    expect(await notes(conversationId)).toEqual([
      ['camp_leader', 'Juniper'],
      ['camp_leader_deleted', 'Juniper'],
    ]);
    expect(await leaderOf(shop.id)).toBeNull();
  });
});
