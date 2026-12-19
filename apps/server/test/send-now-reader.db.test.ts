import { randomUUID } from 'node:crypto';
import { EventType, SUBAGENTS_ACTIVITY } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { getMemberMessage } from '../src/persistence/member-messages.ts';
import { insertChildRun, insertOrchestration } from '../src/persistence/orchestrations.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { openMemberInbox, type MemberInbox } from '../src/workflow/member-inbox.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const opened: MemberInbox[] = [];

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((inbox) => inbox.dispose()));
  await t.cleanup();
});

async function runningTurn() {
  const chat = await startChat(t, '@slow-check go');
  const lease = (await claimNextJob(t.db, 30))!;
  await appendRunEvent(
    t.db,
    lease,
    {
      type: EventType.ACTIVITY_SNAPSHOT,
      messageId: SUBAGENTS_ACTIVITY,
      activityType: SUBAGENTS_ACTIVITY,
      content: { waitingOn: 0 },
      replace: true,
    },
    { transition: { status: 'running' } },
  );
  await insertOrchestration(t.db, {
    runId: chat.runId,
    depth: 'direct',
    depthSource: 'user',
    risk: 'read-only',
  });
  return chat;
}

async function sparkStep(parentRunId: string): Promise<string> {
  const child = await insertChildRun(
    t.db,
    {
      parentRunId,
      role: 'spark',
      stepIndex: 0,
      attempt: 1,
      agentLabel: 'Slowpoke',
      provider: 'claude',
      model: null,
      effort: null,
      mode: 'chat',
      level: 'hands-off',
      prompt: 'Wait a while.',
      route: { name: 'Slowpoke' } as never,
    },
    30,
  );
  return child.runId;
}

function inbox(conversationId: string, runId: string, topRunId: string): MemberInbox {
  const opening = openMemberInbox(pgRunStore(t.db), {
    conversationId,
    runId,
    topRunId,
    pollMs: 10,
    append: async () => null,
  });
  opened.push(opening);
  return opening;
}

async function sentNow(conversationId: string): Promise<string> {
  const id = randomUUID();
  await sendNow(t.db, conversationId, { id, content: 'How is it going?' }, async () => ({
    provider: 'fake',
  }));
  return id;
}

async function stopAsked(runId: string): Promise<Date | null> {
  const { rows } = await t.db.query<{ asked: Date | null }>(
    'SELECT cancel_requested_at AS asked FROM runs WHERE id = $1',
    [runId],
  );
  return rows[0]?.asked ?? null;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('a message sent now while a Spark step runs', () => {
  it('never stops the turn when the step cannot steer, and reaches the agent later', async () => {
    const { conversationId, runId } = await runningTurn();
    const step = inbox(conversationId, await sparkStep(runId), runId);
    step.cannotSteer();
    const id = await sentNow(conversationId);
    await settle();
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'queued' });
    expect(await stopAsked(runId)).toBeNull();

    const delivered: unknown[] = [];
    inbox(conversationId, runId, runId).attach(async (message) => {
      delivered.push(message);
      return true;
    });
    await expect.poll(async () => (await getMemberMessage(t.db, id))?.status).toBe('delivered');
    expect((await getMemberMessage(t.db, id))?.deliveredRunId).toBe(runId);
    await expect.poll(() => delivered).toHaveLength(1);
    expect(await stopAsked(runId)).toBeNull();
  });

  it('never stops the turn before the step’s session is ready', async () => {
    const { conversationId, runId } = await runningTurn();
    inbox(conversationId, await sparkStep(runId), runId);
    const id = await sentNow(conversationId);
    await settle();
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'queued' });
    expect(await stopAsked(runId)).toBeNull();
  });

  it('asks the step once and leaves it for the next turn when the step refuses it', async () => {
    const { conversationId, runId } = await runningTurn();
    const step = inbox(conversationId, await sparkStep(runId), runId);
    let asked = 0;
    const detach = step.attach(async () => {
      asked += 1;
      return false;
    });
    const id = await sentNow(conversationId);
    await expect.poll(() => asked).toBe(1);
    await settle();
    detach();
    expect(asked).toBe(1);
    expect(await getMemberMessage(t.db, id)).toMatchObject({
      status: 'queued',
      deliveredRunId: null,
      delay: 'next_turn',
    });
    expect(await stopAsked(runId)).toBeNull();
  });

  it('still lets a step that can steer take it, as before', async () => {
    const { conversationId, runId } = await runningTurn();
    const stepRun = await sparkStep(runId);
    inbox(conversationId, stepRun, runId).attach(async () => true);
    const id = await sentNow(conversationId);
    await expect.poll(async () => (await getMemberMessage(t.db, id))?.status).toBe('delivered');
    expect((await getMemberMessage(t.db, id))?.deliveredRunId).toBe(stepRun);
  });
});

describe('a message sent now to the agent itself', () => {
  it('waits, without stopping the turn, until the agent’s session is ready', async () => {
    const { conversationId, runId } = await runningTurn();
    const lead = inbox(conversationId, runId, runId);
    const id = await sentNow(conversationId);
    await settle();
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'queued' });
    expect(await stopAsked(runId)).toBeNull();

    lead.attach(async () => true);
    await expect.poll(async () => (await getMemberMessage(t.db, id))?.status).toBe('delivered');
    expect(await stopAsked(runId)).toBeNull();
  });

  it('stops the turn to send it first when the agent cannot be steered at all', async () => {
    const { conversationId, runId } = await runningTurn();
    inbox(conversationId, runId, runId).cannotSteer();
    const id = await sentNow(conversationId);
    await expect.poll(async () => (await getMemberMessage(t.db, id))?.status).toBe('interrupting');
    await expect.poll(() => stopAsked(runId)).not.toBeNull();
  });
});
