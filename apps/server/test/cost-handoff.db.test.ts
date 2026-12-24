import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { chooseCostHandoff, costHandoff } from '../src/compaction/cost-handoff.ts';
import { loadRunInput } from '../src/workflow/run-input.ts';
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
  it('retains a completed agent cycle reply without adding history to normal cycle execution', async () => {
    const { db, chat, run, plan, spend, choose } = await setup();
    await plan();
    await spend(120);
    await db.query("UPDATE runs SET source='agent_cycle', user_message_id=NULL WHERE id=$1", [
      run.id,
    ]);
    const original = await getConversationDetail(db, chat);
    expect((await loadRunInput(db, run.id)).history).toEqual([]);
    const next = await choose('start');
    const fresh = await getConversationDetail(db, next!.conversationId!);
    const summary = fresh!.compactions![0]!.summary;
    expect(summary).toContain('User: Keep reference CP-73455 for the parser');
    expect(summary).toContain('Assistant: ' + original!.messages.at(-1)!.content);
  });

  it('keeps the selected custom ACP agent on a fresh chat', async () => {
    const { db, workspaceId, chat, plan, spend, choose } = await setup();
    await plan();
    await spend(120);
    const agent = randomUUID();
    await db.query(
      `INSERT INTO custom_agents (id, workspace_id, name, source, command)
       VALUES ($1, $2, 'Gemini', 'command', 'gemini')`,
      [agent, workspaceId],
    );
    await db.query("UPDATE conversations SET provider='acp', acp_agent_id=$2 WHERE id=$1", [
      chat,
      agent,
    ]);
    const next = await choose('start');
    const { rows } = await db.query('SELECT provider,acp_agent_id FROM conversations WHERE id=$1', [
      next!.conversationId,
    ]);
    expect(rows[0]).toEqual({ provider: 'acp', acp_agent_id: agent });
  });

  it('retains original decisions and identifiers through consecutive handoffs', async () => {
    const { db, workspaceId, plan, spend, choose } = await setup();
    await plan();
    await spend(120);
    const first = (await choose('start'))!.conversationId!;
    const tickets = Array.from({ length: 20 }, (_, index) => 'NEW-' + (100 + index));
    const { run } = await say(h, first, 'Write tests for the second change ' + tickets.join(' '));
    await db.query('UPDATE runs SET todo=$2, cost_usd=120 WHERE id=$1', [
      run.id,
      JSON.stringify([{ content: 'Write tests', priority: 'high', status: 'completed' }]),
    ]);
    const next = await chooseCostHandoff(db, workspaceId, first, {
      runId: run.id,
      action: 'start',
    });
    const fresh = await getConversationDetail(db, next!.conversationId!);
    const summary = fresh!.compactions![0]!.summary!;
    expect(summary).toContain('Write tests for the second change');
    expect(summary).toContain('Keep reference CP-73455 for the parser');
    const ids = summary.slice(summary.lastIndexOf('## Exact identifiers'));
    expect(ids).toContain('CP-73455');
    expect(ids).toContain('NEW-119');
    expect(ids.match(/(?:NEW|CP)-\d+/g)).toHaveLength(15);
    await say(h, next!.conversationId!, 'Continue');
    const [session] = await sessionsOf(h, next!.conversationId!);
    expect(promptsOf(h, session!.session_id)[0]).toContain(
      'Keep reference CP-73455 for the parser',
    );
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
