import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STARTED_BY_YOU, threadStartedBy } from '@spark-outpost/contracts';
import { listAllThreads } from '../src/persistence/all-threads.ts';
import { listChatAsks } from '../src/persistence/chat-asks.ts';
import { listQueue } from '../src/persistence/chat-queue.ts';
import {
  resolveChatSettings,
  saveCapabilities,
  updateChatSettings,
} from '../src/persistence/chat-settings.ts';
import { deleteConversation } from '../src/persistence/conversation-actions.ts';
import { createConversation } from '../src/persistence/conversations.ts';
import { claimSuggestion, getSuggestion } from '../src/persistence/thread-suggestions.ts';
import { threadRows } from '../src/persistence/threads.ts';
import { turnStart } from '../src/threads/asks.ts';
import { threadNeeds } from '../src/threads/availability.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { planFacts } from '../src/threads/plan-facts.ts';
import { planThreads } from '../src/threads/plan.ts';
import { openThreadLines, USER_STARTED_SUGGESTION } from '../src/threads/open-threads.ts';
import { withSuggesterChoices } from '../src/threads/suggester-choice.ts';
import { startSuggestion } from '../src/threads/suggestion-start.ts';
import {
  SUGGESTION_NOT_HERE,
  startThreadsWithSuggestions,
  suggestionThreadIds,
} from '../src/threads/suggestions.ts';
import { fakeTarget, finishTurn, turnsOf } from './chat-ask-fixtures.ts';
import { addThread, turnIn } from './thread-fixtures.ts';
import { parentChat, projectAt, threadsOf, type ParentChat } from './thread-plan-fixtures.ts';
import { asksOf, endTask, startTask, type StartedTask } from './thread-report-fixtures.ts';
import { connectCliProvider, createTestDb, type TestDb } from './support.ts';

let t: TestDb;
let scratch: string;
let camp: ParentChat;
let api: StartedTask;

const SUGGESTING = [
  'The endpoint is in.',
  'Changed: GET /orders returns total_cents.',
  'Risks: None',
  'Blockers: None',
  'Suggested threads:',
  '- Refund endpoint: Add POST /refunds with the same auth.',
  '- Docs: Describe the new totals.',
].join('\n');

beforeEach(async () => {
  t = await createTestDb();
  await connectCliProvider(t, 'claude');
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'spark-suggest-')));
  camp = await parentChat(t, await projectAt(t, scratch, 'shop'));
  api = await startTask(t, await addThread(t, camp.id, 'Orders API'));
});

afterEach(async () => {
  await t.cleanup();
  await rm(scratch, { recursive: true, force: true });
});

const pass = () => deliveryPass(t.db, fakeTarget);
const deps = () => ({
  db: t.db,
  workspaceId: t.workspaceId,
  resolveTarget: fakeTarget,
  folderExists: async () => true,
});

async function reported(): Promise<{ id: string; title: string }[]> {
  await endTask(t, api, 'succeeded', SUGGESTING);
  await pass();
  const [report] = await asksOf(t, camp.id, 'report');
  return report!.suggestions.map(({ id, title }) => ({ id, title }));
}

async function threadTitles(): Promise<string[]> {
  return (await threadsOf(t, camp.id)).map((row) => row.title);
}

async function agentStarts(suggestionId: string, title: string) {
  const facts = await planFacts(t.db, t.workspaceId, camp.id, async () => true);
  const pieces = [{ title, task: `Build ${title}.`, startsAfter: [], suggestion: suggestionId }];
  const suggestionThreads = await suggestionThreadIds(t.db, camp.id, pieces);
  const plan = planThreads(pieces, { ...facts, suggestionThreads });
  if (plan.kind !== 'plan') throw new Error(plan.message);
  return startThreadsWithSuggestions(deps(), {
    action: {
      action: 'start_threads',
      parent: { id: camp.id, title: 'Camp' },
      pieces: plan.pieces,
    },
    approvalId: null,
    runId: null,
    startedBy: 'agent',
  });
}

describe('suggested threads in a thread’s report', () => {
  it('are stored with the report and named by id in its text', async () => {
    const shown = await reported();

    expect(shown.map((item) => item.title)).toEqual(['Refund endpoint', 'Docs']);
    const [report] = await asksOf(t, camp.id, 'report');
    expect(report!.report?.suggested).toHaveLength(2);
    expect(report!.suggestions.every((item) => item.startedAt === null)).toBe(true);
    expect(report!.body).toContain(
      `- Refund endpoint: Add POST /refunds with the same auth. (suggestion ${shown[0]!.id})`,
    );
  });

  it('start one thread from Start thread, however many clicks arrive', async () => {
    const [refund] = await reported();

    const clicks = await Promise.all([
      startSuggestion(deps(), camp.id, refund!.id),
      startSuggestion(deps(), camp.id, refund!.id),
    ]);
    const later = await startSuggestion(deps(), camp.id, refund!.id);

    expect((await threadTitles()).filter((title) => title === 'Refund endpoint')).toHaveLength(1);
    expect(clicks.some((click) => click.suggestion.startedAt !== null)).toBe(true);
    expect(later).toMatchObject({ already: true, suggestion: { startedBy: 'user' } });
    expect(later.suggestion.thread?.title).toBe('Refund endpoint');
  });

  it('start the thread on the model and effort of the thread that suggested it', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'claude',
      models: [
        { id: 'opus', label: 'Opus 5.5', description: null },
        { id: 'haiku', label: 'Haiku 5.5', description: null },
      ],
      efforts: [
        { id: 'low', label: 'Low', description: null },
        { id: 'high', label: 'High', description: null },
      ],
      defaultModel: 'opus',
    });
    await updateChatSettings(t.db, camp.id, { model: 'opus', effort: 'high' });
    await updateChatSettings(t.db, api.id, { model: 'haiku', effort: 'low' });
    const [refund] = await reported();

    await startSuggestion(deps(), camp.id, refund!.id);

    const { rows } = await t.db.query<{ started_with: { model: string; effort: string } }>(
      `SELECT th.started_with FROM threads th JOIN conversations c ON c.id = th.conversation_id
       WHERE c.title = 'Refund endpoint'`,
    );
    expect(rows[0]?.started_with).toMatchObject({ model: 'haiku', effort: 'low' });
  });

  it('start the thread on Default when the thread that suggested it is on Default', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'claude',
      models: [
        { id: 'opus', label: 'Opus 5.5', description: null },
        { id: 'haiku', label: 'Haiku 5.5', description: null },
      ],
      efforts: [
        { id: 'low', label: 'Low', description: null },
        { id: 'high', label: 'High', description: null },
      ],
      defaultModel: 'opus',
    });
    await updateChatSettings(t.db, camp.id, { model: 'haiku', effort: 'high' });
    await updateChatSettings(t.db, api.id, { model: null, effort: null });
    const onDefault = await resolveChatSettings(t.db, api.id);
    const [refund] = await reported();

    await startSuggestion(deps(), camp.id, refund!.id);

    const { rows } = await t.db.query<{ started_with: { model: string; effort: string } }>(
      `SELECT th.started_with FROM threads th JOIN conversations c ON c.id = th.conversation_id
       WHERE c.title = 'Refund endpoint'`,
    );
    expect(onDefault.effort).not.toBe('high');
    expect(rows[0]?.started_with).toMatchObject({ model: 'opus', effort: onDefault.effort });
  });

  it('store a Default pick as no model on the thread and in its settings', async () => {
    await saveCapabilities(t.db, t.workspaceId, {
      provider: 'claude',
      models: [
        { id: 'default', label: 'Default (recommended)', description: 'Opus 5.5' },
        { id: 'opus', label: 'Opus 5.5', description: null },
        { id: 'haiku', label: 'Haiku 5.5', description: null },
      ],
      efforts: [{ id: 'low', label: 'Low', description: null }],
      defaultModel: 'opus',
    });
    await updateChatSettings(t.db, camp.id, { model: 'haiku' });
    await updateChatSettings(t.db, api.id, { model: 'default' });
    const [refund] = await reported();

    await startSuggestion(deps(), camp.id, refund!.id);

    const { rows } = await t.db.query<{ started_with: { model: string | null }; id: string }>(
      `SELECT th.started_with, c.id FROM threads th JOIN conversations c ON c.id = th.conversation_id
       WHERE c.title = 'Refund endpoint'`,
    );
    expect(rows[0]?.started_with.model).toBeNull();
    expect((await resolveChatSettings(t.db, rows[0]!.id)).model).toBeNull();
  });

  it('give the camp conversation’s agent the same default, and keep what it chose', async () => {
    await updateChatSettings(t.db, api.id, { effort: 'low' });
    const [refund, docs] = await reported();
    const facts = await planFacts(t.db, t.workspaceId, camp.id, async () => true);

    const pieces = await withSuggesterChoices(
      t.db,
      t.workspaceId,
      [
        { title: 'Refunds', task: 'Build it.', suggestion: refund!.id },
        { title: 'Docs', task: 'Write it.', suggestion: docs!.id, effort: 'high' },
        { title: 'Other', task: 'Other work.' },
      ],
      facts.agents,
    );

    expect(pieces[0]).toMatchObject({ agent: 'claude', effort: 'low' });
    expect(pieces[1]).toEqual({
      title: 'Docs',
      task: 'Write it.',
      suggestion: docs!.id,
      effort: 'high',
    });
    expect(pieces[2]).toEqual({ title: 'Other', task: 'Other work.' });
  });

  it('does nothing on a click after the camp conversation’s agent started it', async () => {
    const [refund] = await reported();

    const started = await agentStarts(refund!.id, 'Refunds');
    const click = await startSuggestion(deps(), camp.id, refund!.id);

    expect(started.threads.map((thread) => thread.title)).toEqual(['Refunds']);
    expect(click).toMatchObject({ already: true, suggestion: { startedBy: 'agent' } });
    expect(await threadTitles()).toEqual(['Orders API', 'Refunds']);
    await expect(suggestionThreadIds(t.db, camp.id, [{ suggestion: refund!.id }])).rejects.toThrow(
      'already started',
    );
  });

  it('tell the camp conversation’s next turn which threads the user started', async () => {
    const [refund, docs] = await reported();

    await startSuggestion(deps(), camp.id, refund!.id);
    await agentStarts(docs!.id, 'Docs');

    const lines = await openThreadLines(t.db, camp.id);
    const line = (title: string) => lines.find((text) => text.startsWith(`“${title}”`));
    expect(line('Refund endpoint')).toContain(USER_STARTED_SUGGESTION);
    expect(line('Docs')).not.toContain(USER_STARTED_SUGGESTION);
  });

  it('say the user started it in the Threads tab and in the Lookout', async () => {
    const [refund, docs] = await reported();
    await startSuggestion(deps(), camp.id, refund!.id);
    await agentStarts(docs!.id, 'Docs');

    const byTitle = new Map((await threadRows(t.db, camp.id)).map((row) => [row.title, row]));
    expect(byTitle.get('Refund endpoint')?.startedByYou).toBe(true);
    expect(byTitle.get('Docs')?.startedByYou).toBe(false);
    const listed = await listAllThreads(t.db, t.workspaceId, { statuses: [], camp: null });
    const shown = new Map(listed.map((row) => [row.title, threadStartedBy(row)]));
    expect(shown.get('Refund endpoint')).toBe(STARTED_BY_YOU);
    expect(shown.get('Docs')).not.toBe(STARTED_BY_YOU);
  });

  it('cannot be started from a chat it was not sent to', async () => {
    const [refund] = await reported();
    const other = randomUUID();
    await createConversation(t.db, t.workspaceId, other, { projectIds: [camp.projectId] });

    await expect(startSuggestion(deps(), other, refund!.id)).rejects.toThrow(SUGGESTION_NOT_HERE);
    await expect(suggestionThreadIds(t.db, other, [{ suggestion: refund!.id }])).rejects.toThrow(
      SUGGESTION_NOT_HERE,
    );
    await expect(suggestionThreadIds(t.db, camp.id, [{ suggestion: 'refund' }])).rejects.toThrow(
      SUGGESTION_NOT_HERE,
    );
  });

  it('is marked, not made twice, when Spark stopped after making its thread', async () => {
    const [refund] = await reported();
    const stored = await getSuggestion(t.db, refund!.id);
    await claimSuggestion(t.db, refund!.id);
    const facts = await planFacts(t.db, t.workspaceId, camp.id, async () => true);
    const plan = planThreads([{ title: 'Refund endpoint', task: 'Build it.', startsAfter: [] }], {
      ...facts,
      newId: () => stored!.conversationId,
    });
    if (plan.kind !== 'plan') throw new Error(plan.message);
    await startThreadsWithSuggestions(deps(), {
      action: {
        action: 'start_threads',
        parent: { id: camp.id, title: 'Camp' },
        pieces: plan.pieces,
      },
      approvalId: null,
      runId: null,
      startedBy: 'user',
    });

    const click = await startSuggestion(deps(), camp.id, refund!.id);

    expect(click.already).toBe(true);
    expect(click.suggestion.startedAt).not.toBeNull();
    expect((await threadTitles()).filter((title) => title === 'Refund endpoint')).toHaveLength(1);
  });

  it('starts after a claim that Spark stranded before making the thread', async () => {
    const [refund] = await reported();
    await claimSuggestion(t.db, refund!.id);
    await t.db.query(
      `UPDATE thread_suggestions SET claimed_at = now() - interval '10 minutes' WHERE id = $1`,
      [refund!.id],
    );

    const click = await startSuggestion(deps(), camp.id, refund!.id);

    expect(click).toMatchObject({ already: false, notStarted: null });
    expect(await threadTitles()).toContain('Refund endpoint');
  });

  it('still starts after the thread that suggested it was deleted', async () => {
    const [, docs] = await reported();
    await deleteConversation(t.db, t.workspaceId, api.id);

    const click = await startSuggestion(deps(), camp.id, docs!.id);

    expect(click.suggestion).toMatchObject({ title: 'Docs', thread: { title: 'Docs' } });
    expect(await threadTitles()).toEqual(['Docs']);
  });
});

describe('suggested threads from a chat the user started', () => {
  async function userChat(projectId: string, title = 'Checkout copy'): Promise<string> {
    const id = randomUUID();
    await createConversation(t.db, t.workspaceId, id, { projectIds: [projectId] });
    await t.db.query('UPDATE conversations SET title = $2 WHERE id = $1', [id, title]);
    return id;
  }

  async function endTurn(chatId: string, reply: string): Promise<string> {
    const runId = await turnIn(t, chatId, 'succeeded');
    await finishTurn(t, runId, 'succeeded', reply);
    return runId;
  }

  it('go to the camp conversation once, as a turn that may start them', async () => {
    const chat = await userChat(camp.projectId);
    const runId = await endTurn(chat, SUGGESTING);

    await pass();
    await pass();

    const [sent, ...more] = await asksOf(t, camp.id, 'suggestion');
    expect(more).toEqual([]);
    expect(sent).toMatchObject({ from: { id: chat }, fromRunId: runId, state: null });
    expect(sent!.suggestions.map((item) => item.title)).toEqual(['Refund endpoint', 'Docs']);
    const turn = (await turnsOf(t, camp.id)).find((row) => row.user_message_id === sent!.id);
    expect(await turnStart(t.db, turn!.id)).toMatchObject({ kind: 'suggestion' });
    expect(await threadNeeds(t.db, { conversationId: camp.id, runId: turn!.id })).toMatchObject({
      threads: true,
    });
  });

  it('wait in the queue of a busy camp conversation, never steered into its turn', async () => {
    await turnIn(t, camp.id, 'running');
    const chat = await userChat(camp.projectId);
    await endTurn(chat, SUGGESTING);

    await pass();

    const [sent] = await asksOf(t, camp.id, 'suggestion');
    const steered = await t.db.query('SELECT 1 FROM member_messages WHERE id = $1', [sent!.id]);
    const queued = await t.db.query('SELECT 1 FROM chat_queue WHERE id = $1', [sent!.id]);
    expect([steered.rowCount, queued.rowCount]).toEqual([0, 1]);
    const [item] = await listQueue(t.db, camp.id);
    expect(item!.content).toBe('Suggested threads: Refund endpoint, Docs');
  });

  it('show on the chat that suggested them once the camp conversation starts one', async () => {
    const chat = await userChat(camp.projectId);
    await endTurn(chat, SUGGESTING);
    await pass();
    const [sent] = await asksOf(t, camp.id, 'suggestion');

    await startSuggestion(deps(), camp.id, sent!.suggestions[0]!.id);

    const mine = (await listChatAsks(t.db, chat)).find((ask) => ask.id === sent!.id);
    expect(mine!.suggestions.filter((item) => item.startedAt !== null)).toHaveLength(1);
  });

  it('open the camp conversation when the camp has none yet', async () => {
    const other = await projectAt(t, scratch, 'site');
    const chat = await userChat(other.id);
    await endTurn(chat, SUGGESTING);

    await pass();

    const { rows } = await t.db.query<{ camp_conversation_id: string | null }>(
      'SELECT camp_conversation_id FROM projects WHERE id = $1',
      [other.id],
    );
    const opened = rows[0]!.camp_conversation_id;
    expect(opened).not.toBeNull();
    expect(await asksOf(t, opened!, 'suggestion')).toHaveLength(1);
  });

  it('are not sent for a reply without them, by a thread or by the camp conversation', async () => {
    const chat = await userChat(camp.projectId);
    await endTurn(chat, 'Done. Suggested threads: None');
    await endTurn(camp.id, SUGGESTING);
    await endTurn(api.id, SUGGESTING);

    await pass();

    expect(await asksOf(t, camp.id, 'suggestion')).toEqual([]);
  });
});
