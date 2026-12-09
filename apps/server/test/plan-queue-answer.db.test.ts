import { createHash, randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Approval, Run } from '@spark-outpost/contracts';
import { decideApproval, insertApproval } from '../src/persistence/approvals.ts';
import {
  addToQueue,
  editQueued,
  listQueue,
  takeQueued,
  type NewQueued,
} from '../src/persistence/chat-queue.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { withTransaction } from '../src/persistence/db.ts';
import { answerPlanFromQueue, answerWaitingPlans } from '../src/plans/plan-queue-answer.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { plansOf } from './chat-plan-support.ts';
import { fakeRevisedPlan } from './fake-acp-plans.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { cardsOf, gitRepo, openChat, removeRepo, sendMessage } from './turn-support.ts';
import { connectAgents, NO_RECOVERY_SWEEP, startTurnWorker } from './turn-worker.ts';

let t: TestDb;
let root: string;
let worker: Worker;
let conversationId: string;

beforeEach(async () => {
  t = await createTestDb();
  root = await gitRepo();
  await connectAgents(t);
  worker = startTurnWorker(t, {});
  conversationId = await openChat(t, { root });
  await updateChatSettings(t.db, conversationId, { provider: 'claude', agentMode: 'plan' });
});

afterEach(async () => {
  await t.db.query('DELETE FROM chat_queue WHERE conversation_id = $1', [conversationId]);
  await eventually(async () => {
    for (const card of await cardsOf(t, conversationId)) {
      if (card.status !== 'pending') continue;
      const reject = card.options.find((option) => option.kind === 'reject_once');
      await decideApproval(t.db, t.workspaceId, card.id, {
        optionId: reject?.optionId ?? 'reject',
        scope: 'once',
      }).catch(() => undefined);
    }
    return (await runsOf()).every((run) => run.finishedAt !== null);
  }, 60_000);
  await worker.stop();
  await t.cleanup();
  await removeRepo(root);
});

const PLAN_CHAT = { permission: 'ask', agentMode: 'plan' } as const;
const CHANGE = 'Use tabs instead';
const REVIEW = 'Review the changes in this chat and give me a second opinion.';
const PLANS = 'Add CSV export #nativeplan #planrevises';

const waitingPlan = (after: string | null = null) =>
  eventually(async () => {
    const cards = await cardsOf(t, conversationId);
    return cards.find(
      (card) => card.status === 'pending' && card.payload.plan && card.id !== after,
    );
  }, 60_000);

async function runsOf(): Promise<Run[]> {
  return (await getConversationDetail(t.db, conversationId))?.runs ?? [];
}

async function typedTimes(text: string): Promise<number> {
  const detail = await getConversationDetail(t.db, conversationId);
  return (detail?.messages ?? []).filter(
    (message) => message.role === 'user' && message.content === text,
  ).length;
}

async function planning(): Promise<void> {
  await eventually(async () => {
    const detail = await getConversationDetail(t.db, conversationId);
    return detail?.conversation.planPhase === 'planning';
  }, 60_000);
}

async function queue(item: Partial<NewQueued> = {}): Promise<string> {
  const id = randomUUID();
  await addToQueue(t.db, conversationId, { id, content: CHANGE, ...item });
  return id;
}

const cardOf = async (id: string) =>
  (await cardsOf(t, conversationId)).find((card) => card.id === id);

async function expectLeftWaiting(plan: Approval): Promise<void> {
  expect(await answerPlanFromQueue(t.db, plan.id)).toBeNull();
  expect(await answerWaitingPlans(t.db)).toBe(0);
  expect((await cardOf(plan.id))?.status).toBe('pending');
}

const emptyQueue = () =>
  t.db.query('DELETE FROM chat_queue WHERE conversation_id = $1', [conversationId]);

describe('a change typed while the agent is still planning', { timeout: 120_000 }, () => {
  it('keeps planning when the plan arrives, and runs the message once as the next turn', async () => {
    const first = await sendMessage(t, conversationId, `${PLANS} #planpause`, PLAN_CHAT);
    await planning();
    await queue();

    const next = await eventually(async () => {
      const cards = await cardsOf(t, conversationId);
      const pending = cards.find((card) => card.status === 'pending' && card.payload.plan);
      return pending?.runId !== first ? pending : undefined;
    }, 60_000);
    expect(next.payload.plan).toBe(fakeRevisedPlan(CHANGE));
    const declined = (await cardsOf(t, conversationId)).find((card) => card.runId === first);
    expect(declined).toMatchObject({
      status: 'denied',
      decidedBy: 'user',
      decisionOptionId: 'reject',
    });
    expect(await typedTimes(CHANGE)).toBe(1);
    expect(await runsOf()).toHaveLength(2);
    expect(await listQueue(t.db, conversationId)).toEqual([]);
    const { documents } = await plansOf(t, conversationId);
    expect(documents.map((document) => [document.version, document.status])).toEqual([
      [1, 'rejected'],
      [2, 'proposed'],
    ]);
  });

  it('is answered by the running worker when the change is queued just after the plan arrived', async () => {
    await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    await queue();

    const next = await waitingPlan(plan.id);
    expect(next.payload.plan).toBe(fakeRevisedPlan(CHANGE));
    expect(await cardOf(plan.id)).toMatchObject({ status: 'denied', decidedBy: 'user' });
    expect(await typedTimes(CHANGE)).toBe(1);
    expect(await listQueue(t.db, conversationId)).toEqual([]);
  });
});

describe('a plan that arrived while no worker answered it', { timeout: 120_000 }, () => {
  let plan: Approval;

  beforeEach(async () => {
    await worker.stop();
    const runId = await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    plan = await insertApproval(t.db, {
      runId,
      toolCallId: 'plan1',
      rpcId: null,
      kind: 'other',
      title: 'Approve Plan',
      payload: { command: null, cwd: null, paths: [], diffs: [], truncated: false, plan: '# Plan' },
      options: [
        { optionId: 'exit-plan-default', name: 'Yes, manually approve edits', kind: 'allow_once' },
        { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
      ],
      reason: null,
    });
    await t.db.query(
      `UPDATE runs SET status = 'awaiting_approval', mode = 'do', used_mode = 'plan' WHERE id = $1`,
      [runId],
    );
    await queue();
  });

  afterEach(async () => {
    await t.db.query('DELETE FROM jobs');
    await t.db.query(`UPDATE runs SET status = 'cancelled', finished_at = now()`);
    worker = startTurnWorker(t, {});
  });

  it('answers once when two attempts and the sweep race', async () => {
    const answers = await Promise.all([
      answerPlanFromQueue(t.db, plan.id),
      answerPlanFromQueue(t.db, plan.id),
      answerWaitingPlans(t.db),
    ]);
    expect(answers.filter((answer) => answer !== null && answer !== 0)).toHaveLength(1);
    expect(await cardOf(plan.id)).toMatchObject({
      status: 'denied',
      decidedBy: 'user',
      decisionOptionId: 'reject',
    });
    expect(await answerWaitingPlans(t.db)).toBe(0);
    expect((await listQueue(t.db, conversationId)).map((item) => item.content)).toEqual([CHANGE]);
  });

  it('is answered by the first sweep after a restart, and keeps the message', async () => {
    expect((await cardOf(plan.id))?.status).toBe('pending');
    expect(await answerWaitingPlans(t.db)).toBe(1);
    expect((await cardOf(plan.id))?.status).toBe('denied');
    expect((await listQueue(t.db, conversationId)).map((item) => item.content)).toEqual([CHANGE]);
    expect(await typedTimes(CHANGE)).toBe(0);
  });
});

describe('what never answers a plan', { timeout: 120_000 }, () => {
  beforeEach(async () => {
    await worker.stop();
    worker = startTurnWorker(t, { recoveryEveryMs: NO_RECOVERY_SWEEP });
  });

  it('leaves the plan for a message the user did not type in the composer', async () => {
    await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    for (const origin of ['workflow', 'chat', 'assistant', 'voice', 'pages'] as const) {
      await queue({ origin });
      await expectLeftWaiting(plan);
      await emptyQueue();
    }
    await queue({ content: '/compact' });
    await expectLeftWaiting(plan);
  });

  it('leaves the plan for a message a slash command wrote, and answers for the same text typed', async () => {
    await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    const id = await queue({ content: REVIEW, fromCommand: true });
    await expectLeftWaiting(plan);

    await editQueued(t.db, conversationId, id, CHANGE);
    expect(await listQueue(t.db, conversationId)).toMatchObject([
      { id, content: CHANGE, fromCommand: true },
    ]);
    await expectLeftWaiting(plan);

    await emptyQueue();
    await queue({ content: REVIEW });
    expect((await listQueue(t.db, conversationId))[0]).not.toHaveProperty('fromCommand');
    expect(await answerWaitingPlans(t.db)).toBe(1);
    expect(await cardOf(plan.id)).toMatchObject({
      status: 'denied',
      decidedBy: 'user',
      decisionOptionId: 'reject',
    });
  });

  it('leaves the plan that arrives after a slash command was queued during planning', async () => {
    await sendMessage(t, conversationId, `${PLANS} #planpause`, PLAN_CHAT);
    await planning();
    await queue({ content: REVIEW, fromCommand: true });

    const plan = await waitingPlan();
    await expectLeftWaiting(plan);
    expect((await listQueue(t.db, conversationId)).map((item) => item.content)).toEqual([REVIEW]);
    expect(await typedTimes(REVIEW)).toBe(0);
  });

  it('leaves the plan for a message queued before the planning turn started', async () => {
    const runId = await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    const id = await queue();
    await t.db.query(
      `UPDATE chat_queue SET created_at = (SELECT created_at FROM runs WHERE id = $2)
         - interval '1 second' WHERE id = $1`,
      [id, runId],
    );
    await expectLeftWaiting(plan);
  });

  it('leaves a plan in a chat Spark does not show as planning', async () => {
    await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    await t.db.query('DELETE FROM conversation_projects WHERE conversation_id = $1', [
      conversationId,
    ]);
    await queue();
    await expectLeftWaiting(plan);
  });

  it('looks only at the next queued message', async () => {
    await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    const report = await queue({ origin: 'workflow', content: 'Review found nothing' });
    await queue();
    await expectLeftWaiting(plan);

    await takeQueued(t.db, conversationId, report);
    expect(await answerWaitingPlans(t.db)).toBe(1);
    expect((await cardOf(plan.id))?.status).toBe('denied');
  });

  it('leaves the plan while another card waits before it', async () => {
    const runId = await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    const earlier = await insertApproval(t.db, {
      runId,
      toolCallId: 'earlier',
      rpcId: null,
      kind: 'execute',
      title: 'Run ls',
      payload: { command: 'ls', cwd: null, paths: [], diffs: [], truncated: false },
      options: [
        { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
        { optionId: 'no', name: 'No', kind: 'reject_once' },
      ],
      reason: null,
    });
    await t.db.query(
      `UPDATE approvals SET created_at = (SELECT created_at FROM approvals WHERE id = $2)
         - interval '1 second' WHERE id = $1`,
      [earlier.id, plan.id],
    );
    await queue();
    await expectLeftWaiting(plan);
    expect((await cardOf(earlier.id))?.status).toBe('pending');
  });

  it('follows the device that queued the message', async () => {
    await sendMessage(t, conversationId, PLANS, PLAN_CHAT);
    const plan = await waitingPlan();
    const deviceId = randomUUID();
    await t.db.query(
      `INSERT INTO remote_devices (id, workspace_id, name, token_hash, revoked_at)
       VALUES ($1, $2, 'Phone', $3, now())`,
      [deviceId, t.workspaceId, createHash('sha256').update(deviceId).digest('hex')],
    );
    await withTransaction(t.db, async (client) => {
      const id = randomUUID();
      await addToQueue(client, conversationId, { id, content: CHANGE });
      await client.query('INSERT INTO remote_messages (message_id, device_id) VALUES ($1, $2)', [
        id,
        deviceId,
      ]);
    });
    await expectLeftWaiting(plan);

    await t.db.query('UPDATE remote_devices SET revoked_at = NULL WHERE id = $1', [deviceId]);
    const answered = await answerPlanFromQueue(t.db, plan.id);
    expect(answered).toMatchObject({
      status: 'denied',
      decidedBy: 'user',
      answeredDevice: { id: deviceId, name: 'Phone' },
    });
  });
});
