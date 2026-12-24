import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { chooseCostHandoff, costHandoff } from '../src/compaction/cost-handoff.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { updateProfile } from '../src/persistence/setup.ts';
import {
  newChat,
  promptsOf,
  sessionsOf,
  say,
  startCompactionHarness,
  type CompactionHarness,
} from './compaction-support.ts';

let h: CompactionHarness;

afterEach(async () => {
  await h.stop();
});

async function setup() {
  h = await startCompactionHarness();
  const { db, workspaceId } = h.t;
  const chat = await newChat(h, 'hands-off');
  const { run } = await say(h, chat, 'Keep reference CP-73455 for the parser');
  const spend = (cost: number) =>
    db.query('UPDATE runs SET cost_usd = $2 WHERE id = $1', [run.id, cost]);
  const offer = () => costHandoff(db, workspaceId, chat);
  const choose = (action: 'start' | 'keep') =>
    chooseCostHandoff(db, workspaceId, chat, { runId: run.id, action });
  const plan = async () => {
    await db.query('UPDATE runs SET todo = $2 WHERE id = $1', [
      run.id,
      JSON.stringify([{ content: 'Write parser', priority: 'high', status: 'completed' }]),
    ]);
  };
  return { db, workspaceId, chat, run, spend, offer, choose, plan };
}

describe('cost handoffs', () => {
  it('suggests once for a newly merged PR above the threshold and snoozes to double the actual spend', async () => {
    const { db, workspaceId, chat, run, spend, offer, choose } = await setup();
    await spend(120);
    expect(await offer()).toBeNull();
    const task = randomUUID();
    await db.query("INSERT INTO tasks (id, conversation_id, title) VALUES ($1,$2,'Parser')", [
      task,
      chat,
    ]);
    await db.query(
      `INSERT INTO pr_watches (id, workspace_id, conversation_id, task_id, host, owner, repo,
       number, url, branch, opened_via, opened_run_id,pr_state)
     VALUES ($1, $2, $3, $4, 'github.com', 'acme', 'app', 7,
       'https://github.com/acme/app/pull/7', 'spark/parser', 'agent', $5,'merged')`,
      [randomUUID(), workspaceId, chat, task, run.id],
    );
    await spend(99);
    expect(await offer()).toBeNull();
    await spend(120);
    expect(await offer()).toEqual({ runId: run.id, pull: 7, costUsd: 120 });
    await choose('keep');
    await spend(239.99);
    expect(await offer()).toBeNull();
    await spend(240);
    expect(await offer()).toBeTruthy();
    await say(h, chat, 'New task');
    expect(await offer()).toBeNull();
    expect(await choose('start')).toBeNull();
  });
  it('honors off and a custom amount, and rejects a stale choice while running', async () => {
    const { db, workspaceId, run, spend, offer, choose, plan } = await setup();
    await spend(1);
    await plan();
    await updateProfile(db, workspaceId, { handoffUsd: null });
    expect(await offer()).toBeNull();
    await updateProfile(db, workspaceId, { handoffUsd: 0.01 });
    expect(await offer()).toEqual({ runId: run.id, pull: null, costUsd: 1 });
    await db.query("UPDATE runs SET status = 'running', finished_at = NULL WHERE id = $1", [
      run.id,
    ]);
    expect(await offer()).toBeNull();
    expect(await choose('start')).toBeNull();
  });
  it('links one fresh chat, keeps the latest request and reply, and supplies context to the next turn', async () => {
    const { db, chat, spend, offer, choose, plan } = await setup();
    await spend(120);
    await plan();
    const original = await getConversationDetail(db, chat);
    const results = await Promise.all([choose('start'), choose('start')]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const id = results.find(Boolean)!.conversationId!;
    expect(await offer()).toBeNull();
    const old = await getConversationDetail(db, chat);
    expect(old?.messages).toEqual(original?.messages);
    expect(old?.continuedIn).toHaveLength(1);
    const fresh = await getConversationDetail(db, id);
    expect(fresh?.runs).toEqual([]);
    const seed = fresh?.compactions?.[0];
    expect(seed?.fromConversationId).toBe(chat);
    expect(seed?.summary).toContain('CP-73455');
    expect(seed?.summary).toContain(original!.messages.at(-1)!.content);
    await say(h, id, 'Now write tests');
    const [session] = await sessionsOf(h, id);
    expect(promptsOf(h, session!.session_id)[0]).toContain('CP-73455');
  });
});
