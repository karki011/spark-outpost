import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Approval, Run } from '@spark-outpost/contracts';
import { ApprovalConflictError, decideApproval } from '../src/persistence/approvals.ts';
import { addToQueue, listQueue } from '../src/persistence/chat-queue.ts';
import { updateChatSettings } from '../src/persistence/chat-settings.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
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
  worker = startTurnWorker(t, { recoveryEveryMs: NO_RECOVERY_SWEEP });
  conversationId = await openChat(t, { root });
  await updateChatSettings(t.db, conversationId, { provider: 'claude', agentMode: 'plan' });
});

afterEach(async () => {
  await eventually(async () => {
    for (const card of await cardsOf(t, conversationId)) {
      if (card.status === 'pending') await keepPlanning(card).catch(() => undefined);
    }
    return (await runsOf()).every((run) => run.finishedAt !== null);
  }, 60_000);
  await worker.stop();
  await t.cleanup();
  await removeRepo(root);
});

const PLAN_CHAT = { permission: 'ask', agentMode: 'plan' } as const;
const CHANGE = 'Use tabs instead';

const waitingPlan = (after: string | null = null) =>
  eventually(async () => {
    const cards = await cardsOf(t, conversationId);
    return cards.find(
      (card) => card.status === 'pending' && card.payload.plan && card.id !== after,
    );
  }, 60_000);

const keepPlanning = (plan: Approval) =>
  decideApproval(t.db, t.workspaceId, plan.id, {
    optionId: 'reject',
    scope: 'once',
    payloadHash: plan.payloadHash,
  });

async function runsOf(): Promise<Run[]> {
  return (await getConversationDetail(t.db, conversationId))?.runs ?? [];
}

async function typedTimes(text: string): Promise<number> {
  const detail = await getConversationDetail(t.db, conversationId);
  return (detail?.messages ?? []).filter(
    (message) => message.role === 'user' && message.content === text,
  ).length;
}

describe('a message typed while a plan waits for review', { timeout: 120_000 }, () => {
  it('starts the next turn after keep planning, once, and the agent plans again', async () => {
    const first = await sendMessage(
      t,
      conversationId,
      'Add CSV export #nativeplan #planrevises',
      PLAN_CHAT,
    );
    const plan = await waitingPlan();
    await addToQueue(t.db, conversationId, { id: randomUUID(), content: CHANGE });
    expect(await typedTimes(CHANGE)).toBe(0);

    const answered = await keepPlanning(plan);
    expect(answered).toMatchObject({ status: 'denied', decidedBy: 'user' });

    const next = await waitingPlan(plan.id);
    expect(next.payload.plan).toBe(fakeRevisedPlan(CHANGE));
    const runs = await runsOf();
    expect(runs.find((run) => run.id === first)?.status).toBe('succeeded');
    expect(runs).toHaveLength(2);
    expect(await typedTimes(CHANGE)).toBe(1);
    expect(await listQueue(t.db, conversationId)).toEqual([]);
    const { documents } = await plansOf(t, conversationId);
    expect(documents.map((document) => [document.version, document.status])).toEqual([
      [1, 'rejected'],
      [2, 'proposed'],
    ]);
  });

  it('keeps one answer when keep planning and an approval race', async () => {
    await sendMessage(t, conversationId, 'Add CSV export #nativeplan', PLAN_CHAT);
    const plan = await waitingPlan();
    const approve = decideApproval(t.db, t.workspaceId, plan.id, {
      optionId: 'exit-plan-default',
      scope: 'once',
      payloadHash: plan.payloadHash,
    });
    const answers = await Promise.allSettled([keepPlanning(plan), keepPlanning(plan), approve]);
    const settled = answers.filter((answer) => answer.status === 'fulfilled');
    const refused = answers.filter((answer) => answer.status === 'rejected');
    expect(settled).toHaveLength(1);
    expect(refused).toHaveLength(2);
    for (const answer of refused) expect(answer.reason).toBeInstanceOf(ApprovalConflictError);
    const [card] = (await cardsOf(t, conversationId)).filter((entry) => entry.id === plan.id);
    expect(card?.status).toBe(settled[0]?.value.status);
  });

  it('keeps the queued message through a worker restart and sends it once', async () => {
    await sendMessage(t, conversationId, 'Add CSV export #nativeplan #planrevises', PLAN_CHAT);
    const plan = await waitingPlan();
    await addToQueue(t.db, conversationId, { id: randomUUID(), content: CHANGE });
    await keepPlanning(plan);
    await worker.stop();
    const before = (await listQueue(t.db, conversationId)).length + (await typedTimes(CHANGE));
    expect(before).toBe(1);

    worker = startTurnWorker(t, {});
    await eventually(async () => (await typedTimes(CHANGE)) === 1, 60_000);
    expect(await listQueue(t.db, conversationId)).toEqual([]);
    expect(await typedTimes(CHANGE)).toBe(1);
  });
});
