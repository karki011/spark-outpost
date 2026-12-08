import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  APPROVAL_REQUESTED,
  PLAN_DRAFT_ACTIVITY,
  type Approval,
  type ConversationDetail,
} from '@spark-outpost/contracts';
import { decideApproval } from '../src/persistence/approvals.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import { agreedPlans } from '../src/plans/agreed-plans.ts';
import type { Worker } from '../src/workflow/worker.ts';
import { FAKE_LONG_PLAN, FAKE_PLAN_COMMAND, FAKE_PLAN_DRAFT } from './fake-acp-plans.ts';
import { createTestDb, eventually, type TestDb } from './support.ts';
import { driveToEnd, gitRepo, openChat, removeRepo, sendMessage } from './turn-support.ts';
import { connectAgents, startTurnWorker } from './turn-worker.ts';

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
});

afterEach(async () => {
  await worker.stop();
  await t.cleanup();
  await removeRepo(root);
});

const MANUAL = { permission: 'do', agentMode: 'default' } as const;

async function detailOf(): Promise<ConversationDetail> {
  return (await getConversationDetail(t.db, conversationId))!;
}

async function waitingCard(title: string): Promise<Approval> {
  return eventually(async () => {
    const { approvals } = await detailOf();
    return approvals.find((card) => card.status === 'pending' && card.title === title);
  }, 60_000);
}

async function cardEventStored(runId: string, card: Approval): Promise<void> {
  await eventually(async () => {
    const { rows } = await t.db.query(
      `SELECT 1 FROM run_events WHERE run_id = $1
       AND payload->>'name' = $2 AND payload->'value'->>'id' = $3`,
      [runId, APPROVAL_REQUESTED, card.id],
    );
    return rows.length > 0 ? true : undefined;
  }, 60_000);
}

async function lateDraft(runId: string, body: string): Promise<void> {
  await t.db.query(
    `INSERT INTO run_events (run_id, seq, type, payload)
     SELECT $1, max(seq) + 1, 'ACTIVITY_SNAPSHOT', $2::jsonb FROM run_events WHERE run_id = $1`,
    [runId, JSON.stringify({ activityType: PLAN_DRAFT_ACTIVITY, content: { body } })],
  );
}

async function answer(card: Approval, optionId: string): Promise<void> {
  await decideApproval(t.db, t.workspaceId, card.id, { scope: 'once', optionId });
}

describe('the plan phase of a chat', { timeout: 120_000 }, () => {
  it('is Planning with the draft while Claude plans, Plan ready on the card, and over once approved', async () => {
    const runId = await sendMessage(
      t,
      conversationId,
      'Add CSV export #planmode #plandraft #longplan #plancommand',
      MANUAL,
    );

    const command = await waitingCard(FAKE_PLAN_COMMAND);
    const planning = await eventually(async () => {
      const detail = await detailOf();
      return detail.tasks.length > 0 && (await agreedPlans(t.db, conversationId)).draft
        ? detail
        : null;
    });
    expect(planning.conversation.planPhase).toBe('planning');
    expect(planning.conversation.needsInput).toBe(true);
    expect(planning.tasks.map((task) => task.hasPlan)).toEqual([true]);
    expect(planning.plans?.planned).toEqual([]);
    expect(planning.plans?.inPlanMode).toEqual([runId]);
    expect(await agreedPlans(t.db, conversationId)).toEqual({
      documents: [],
      staleFiles: [],
      draft: { runId, body: FAKE_PLAN_DRAFT, writing: true },
    });

    await t.db.query(`UPDATE conversations SET kind = 'crew' WHERE id = $1`, [conversationId]);
    expect((await detailOf()).conversation.planPhase).toBeNull();
    await t.db.query(`UPDATE conversations SET kind = 'chat' WHERE id = $1`, [conversationId]);

    await answer(command, 'yes');
    const plan = await waitingCard('Approve Plan');
    const ready = await detailOf();
    expect(ready.conversation.planPhase).toBe('ready');
    expect(ready.conversation.attention?.kind).toBe('plan');
    expect(ready.plans?.planned).toEqual([runId]);
    const [proposed] = (await agreedPlans(t.db, conversationId)).documents;
    expect(ready.plans?.onCards).toEqual([{ approvalId: plan.id, documentId: proposed!.id }]);
    await t.db.query(`UPDATE plan_documents SET body = body || ' x' WHERE conversation_id = $1`, [
      conversationId,
    ]);
    expect((await detailOf()).plans?.onCards).toEqual([]);
    await t.db.query(
      `UPDATE plan_documents SET body = left(body, length(body) - 2) WHERE conversation_id = $1`,
      [conversationId],
    );
    const waiting = await agreedPlans(t.db, conversationId);
    expect(waiting.draft).toBeNull();
    expect(waiting.documents).toEqual([
      expect.objectContaining({ version: 1, status: 'proposed', body: FAKE_LONG_PLAN }),
    ]);

    await cardEventStored(runId, plan);
    await lateDraft(runId, FAKE_LONG_PLAN);
    expect((await agreedPlans(t.db, conversationId)).draft).toBeNull();
    await lateDraft(runId, '# A rewritten plan');
    expect((await agreedPlans(t.db, conversationId)).draft).toEqual({
      runId,
      body: '# A rewritten plan',
      writing: true,
    });
    const before = await t.db.query<{ status: string }>(`SELECT status FROM runs WHERE id = $1`, [
      runId,
    ]);
    await t.db.query(`UPDATE runs SET status = 'outcome_unknown' WHERE id = $1`, [runId]);
    expect((await agreedPlans(t.db, conversationId)).draft).toMatchObject({ writing: false });
    await t.db.query(`UPDATE runs SET status = $2 WHERE id = $1`, [runId, before.rows[0]!.status]);
    expect((await detailOf()).plans?.onCards).toEqual([]);
    await lateDraft(runId, FAKE_LONG_PLAN);
    expect((await agreedPlans(t.db, conversationId)).draft).toBeNull();
    await t.db.query(
      `DELETE FROM run_events WHERE run_id = $1 AND payload->'content'->>'body' = $2`,
      [runId, '# A rewritten plan'],
    );
    expect((await detailOf()).plans?.onCards?.map((card) => card.approvalId)).toEqual([plan.id]);

    await answer(plan, 'exit-plan-default');
    const { run } = await driveToEnd(t, conversationId, runId);
    expect(run.status).toBe('succeeded');
    const done = await detailOf();
    expect(done.conversation.planPhase).toBeNull();
    expect(done.plans?.planned).toEqual([runId]);
    expect(done.plans?.inPlanMode).toEqual([]);
    expect(done.tasks.map((task) => task.hasPlan)).toEqual([true]);
    const agreed = await agreedPlans(t.db, conversationId);
    expect(agreed.draft).toBeNull();
    expect(agreed.documents.map((document) => document.status)).toEqual(['approved']);
  });

  it('leaves the phase once the plan approval moved the session out of Plan mode', async () => {
    const runId = await sendMessage(t, conversationId, 'Add CSV export #planmode', MANUAL);
    const plan = await waitingCard('Approve Plan');
    await answer(plan, 'exit-plan-default');
    await driveToEnd(t, conversationId, runId);

    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [runId]);
    expect((await detailOf()).conversation.planPhase).toBeNull();
  });

  it('reads a Codex /plan turn as Planning from the message the user typed', async () => {
    const runId = await sendMessage(t, conversationId, '/plan Add CSV export #proposedplan', {
      provider: 'codex',
      permission: 'do',
      agentMode: 'agent-full-access',
    });
    const { run } = await driveToEnd(t, conversationId, runId);
    expect(run.status).toBe('succeeded');
    const done = await detailOf();
    expect(done.conversation.planPhase).toBeNull();
    expect(done.plans?.planned).toEqual([runId]);
    expect(done.tasks.every((task) => task.hasPlan === true)).toBe(true);

    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [runId]);
    expect((await detailOf()).conversation.planPhase).toBe('planning');
  });

  it('shows no phase for an ordinary build turn', async () => {
    const runId = await sendMessage(t, conversationId, 'Add CSV export #build', MANUAL);
    const { run } = await driveToEnd(t, conversationId, runId);
    expect(run.status).toBe('succeeded');
    const done = await detailOf();
    expect(done.plans?.planned).toEqual([]);
    expect(done.plans?.inPlanMode).toEqual([]);
    expect(done.tasks.some((task) => task.hasPlan === true)).toBe(false);

    await t.db.query(`UPDATE runs SET status = 'running' WHERE id = $1`, [runId]);
    expect((await detailOf()).conversation.planPhase).toBeNull();
  });
});
