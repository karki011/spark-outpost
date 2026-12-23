import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { randomUUID } from 'node:crypto';
import { EventType, SUBAGENTS_ACTIVITY, type RunEvent } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addToQueue, editQueued, listQueue } from '../src/persistence/chat-queue.ts';
import { getMemberMessage } from '../src/persistence/member-messages.ts';
import { handQueueToWaitingTurn } from '../src/persistence/queue-handoff.ts';
import { SESSION_CLOSE_REASONS } from '../src/persistence/provider-sessions.ts';
import { setSparkPaused } from '../src/persistence/spark-pause.ts';
import { claimNextJob } from '../src/persistence/jobs.ts';
import { requestCancel } from '../src/persistence/runs.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import { openMemberInbox } from '../src/workflow/member-inbox.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { duringUnsavedStop, untilBlockedBy } from './lock-support.ts';
import { connectCliProvider, createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const target = async () => ({ provider: 'fake' });

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

const waitingOn = (count: number): RunEvent => ({
  type: EventType.ACTIVITY_SNAPSHOT,
  messageId: SUBAGENTS_ACTIVITY,
  activityType: SUBAGENTS_ACTIVITY,
  content: { waitingOn: count },
  replace: true,
});

async function waitingTurn() {
  const chat = await startChat(t, 'Work');
  const lease = (await claimNextJob(t.db, 30))!;
  await appendRunEvent(t.db, lease, waitingOn(1), { transition: { status: 'running' } });
  return { ...chat, lease };
}

async function offerCommands(
  conversationId: string,
  { closeReason = null as string | null, provider = 'fake', name = 'context' } = {},
) {
  await t.db.query(
    `INSERT INTO provider_sessions
       (id, conversation_id, provider, agent_key, session_id, cwd, settings_hash, available_commands,
        closed_at, close_reason)
     VALUES ($1, $2, $6::text, 'chat:' || $6::text, $3, '/work', 'h', $4::jsonb,
       CASE WHEN $5::text IS NULL THEN NULL ELSE now() END, $5)`,
    [
      randomUUID(),
      conversationId,
      randomUUID(),
      JSON.stringify([{ name, description: '', hint: null }]),
      closeReason,
      provider,
    ],
  );
}

async function queued(conversationId: string, content: string) {
  const id = randomUUID();
  await addToQueue(t.db, conversationId, { id, content });
  return id;
}

const contents = async (conversationId: string) =>
  (await listQueue(t.db, conversationId)).map((item) => item.content);

describe('queued messages while the agent only waits', () => {
  it('hands over only what the user typed, and never twice', async () => {
    const { conversationId, runId } = await waitingTurn();
    const typed = await queued(conversationId, 'Typed');
    const fromAsk = randomUUID();
    await addToQueue(t.db, conversationId, { id: fromAsk, content: 'Ask', origin: 'assistant' });
    const spoken = randomUUID();
    await addToQueue(t.db, conversationId, { id: spoken, content: 'Said', origin: 'voice' });

    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([typed]);
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([]);
    expect(await contents(conversationId)).toEqual(['Ask', 'Said']);
    expect(await getMemberMessage(t.db, typed)).toMatchObject({ urgency: 'now', runId });

    const bounced = await queued(conversationId, 'Bounced');
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [bounced])).toEqual([]);
  });

  it('keeps a command, and what was written after it, for the end of the turn', async () => {
    const { conversationId, runId } = await waitingTurn();
    await offerCommands(conversationId);
    const first = await queued(conversationId, 'First');
    const command = await queued(conversationId, '/context');
    await queued(conversationId, 'After');
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([first]);
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([]);

    expect(await sendNow(t.db, conversationId, { id: command }, target)).toBe('queued');
    const sent = { id: randomUUID(), content: '/context' };
    expect(await sendNow(t.db, conversationId, sent, target)).toBe('queued');
    expect(await contents(conversationId)).toEqual(['/context', 'After', '/context']);
    expect(await getMemberMessage(t.db, sent.id)).toBeNull();
  });

  it('holds /plan and blocked commands whatever the agent offers, and no command of a session that was closed', async () => {
    const { conversationId, runId } = await waitingTurn();
    await offerCommands(conversationId, { closeReason: SESSION_CLOSE_REASONS.fresh });
    const plan = { id: randomUUID(), content: '/plan add search' };
    expect(await sendNow(t.db, conversationId, plan, target)).toBe('queued');
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([]);
    const clear = { id: randomUUID(), content: '/clear' };
    expect(await sendNow(t.db, conversationId, clear, target)).toBe('queued');
    const gone = { id: randomUUID(), content: '/context' };
    expect(await sendNow(t.db, conversationId, gone, target)).toBe('steering');
  });

  it('goes by the commands of the agent that runs, not the one picked for the next turn', async () => {
    const { conversationId } = await waitingTurn();
    await offerCommands(conversationId);
    await connectCliProvider(t, 'claude');
    await offerCommands(conversationId, { provider: 'claude', name: 'review' });
    const running = { id: randomUUID(), content: '/context' };
    expect(await sendNow(t.db, conversationId, running, target)).toBe('queued');
    const next = { id: randomUUID(), content: '/review this' };
    expect(await sendNow(t.db, conversationId, next, target)).toBe('steering');
  });

  it('hands over a message that starts with a path, not a command', async () => {
    const { conversationId, runId } = await waitingTurn();
    await offerCommands(conversationId);
    const path = await queued(conversationId, '/tmp is full, can you check?');
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([path]);
    const now = { id: randomUUID(), content: '/tmp is still full' };
    expect(await sendNow(t.db, conversationId, now, target)).toBe('steering');
  });

  it('leaves the queue alone once the user stopped the turn', async () => {
    const { conversationId, runId } = await waitingTurn();
    await queued(conversationId, 'Typed before');
    await requestCancel(t.db, runId);
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([]);
    expect(await contents(conversationId)).toEqual(['Typed before']);
  });

  it('leaves the queue alone when a Stop is still being saved', async () => {
    const { conversationId, runId } = await waitingTurn();
    await queued(conversationId, 'Typed');
    await duringUnsavedStop(t, runId, async (stopSaved) => {
      const handed = handQueueToWaitingTurn(t.db, conversationId, runId, []);
      await stopSaved();
      expect(await handed).toEqual([]);
    });
    expect(await contents(conversationId)).toEqual(['Typed']);
  });

  it('keeps a message that an edit turns into a command during the handoff', async () => {
    const { conversationId, runId } = await waitingTurn();
    await offerCommands(conversationId);
    const id = await queued(conversationId, 'Plain');
    const editor = await t.db.connect();
    try {
      await editor.query('BEGIN');
      await editQueued(editor, conversationId, id, '/context');
      const handed = handQueueToWaitingTurn(t.db, conversationId, runId, []);
      await untilBlockedBy(t, editor);
      await editor.query('COMMIT');
      expect(await handed).toEqual([]);
    } finally {
      editor.release();
    }
    expect(await contents(conversationId)).toEqual(['/context']);
  });

  it('never stops the turn for a queued message the agent could not take', async () => {
    const { conversationId, runId, lease } = await waitingTurn();
    const id = await queued(conversationId, 'Typed');
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      append: async () => null,
    });
    let asked = 0;
    inbox.attach(async () => {
      await appendRunEvent(t.db, lease, waitingOn(0));
      asked += 1;
      return false;
    });
    try {
      await expect.poll(() => asked).toBe(1);
      await expect.poll(() => contents(conversationId)).toEqual(['Typed']);
      await expect.poll(() => getMemberMessage(t.db, id)).toBeNull();
      const { rows } = await t.db.query<{ asked: Date | null }>(
        'SELECT cancel_requested_at AS asked FROM runs WHERE id = $1',
        [runId],
      );
      expect(rows[0]?.asked).toBeNull();
    } finally {
      await inbox.dispose();
    }
  });

  it('keeps a message queued while the agent says later, and delivers it once', async () => {
    const { conversationId, runId } = await waitingTurn();
    const id = randomUUID();
    await sendNow(t.db, conversationId, { id, content: 'Steer' }, target);
    const announced: unknown[] = [];
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      append: async (event) => {
        announced.push(event);
        return null;
      },
    });
    const outcomes: Array<boolean | 'later'> = ['later', 'later', true];
    const delivered: unknown[] = [];
    inbox.attach(async (message) => {
      const outcome = outcomes.shift() ?? false;
      if (outcome === true) delivered.push(message);
      return outcome;
    });
    try {
      await expect.poll(() => delivered.length).toBe(1);
      await expect.poll(() => announced.length).toBe(2);
      expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'delivered' });
      expect(outcomes).toEqual([]);
    } finally {
      await inbox.dispose();
    }
  });

  it('marks a held message missed on Stop', async () => {
    const { conversationId, runId } = await waitingTurn();
    const id = randomUUID();
    await sendNow(t.db, conversationId, { id, content: 'Steer' }, target);
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      append: async () => null,
    });
    let asked = 0;
    inbox.attach(async () => {
      asked += 1;
      return 'later';
    });
    await expect.poll(() => asked).toBeGreaterThan(1);
    await inbox.dispose(true);
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'missed' });
  });

  it('marks a message missed on Stop while the agent has not answered it yet', async () => {
    const { conversationId, runId } = await waitingTurn();
    const id = randomUUID();
    await sendNow(t.db, conversationId, { id, content: 'Steer' }, target);
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      append: async () => null,
    });
    let asked = 0;
    inbox.attach(() => {
      asked += 1;
      return new Promise(() => undefined);
    });
    await expect.poll(() => asked).toBe(1);
    await inbox.dispose(true);
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'missed' });
  });

  it('keeps the agent’s answer to a message it was still answering when the turn ends', async () => {
    const { conversationId, runId } = await waitingTurn();
    const id = randomUUID();
    await sendNow(t.db, conversationId, { id, content: 'Steer' }, target);
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      append: async () => null,
    });
    let answer: (outcome: 'later') => void = () => undefined;
    let asked = 0;
    inbox.attach(
      () =>
        new Promise((resolve) => {
          asked += 1;
          answer = resolve;
        }),
    );
    await expect.poll(() => asked).toBe(1);
    const disposing = inbox.dispose();
    answer('later');
    await disposing;
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'queued' });
  });

  it('stops waiting for an answer that never comes when the turn ends', async () => {
    const { conversationId, runId } = await waitingTurn();
    const id = randomUUID();
    await sendNow(t.db, conversationId, { id, content: 'Steer' }, target);
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      answerWaitMs: 50,
      append: async () => null,
    });
    let asked = 0;
    inbox.attach(() => {
      asked += 1;
      return new Promise(() => undefined);
    });
    await expect.poll(() => asked).toBe(1);
    const disposing = inbox.dispose();
    const next = randomUUID();
    await sendNow(t.db, conversationId, { id: next, content: 'Then this' }, target);
    await disposing;
    expect(await getMemberMessage(t.db, id)).toMatchObject({ status: 'missed' });
    expect(await getMemberMessage(t.db, next)).toMatchObject({ status: 'queued' });
  });

  it('keeps them queued while the agent works or Spark is paused', async () => {
    const { conversationId, runId, lease } = await waitingTurn();
    await queued(conversationId, 'Typed');
    await setSparkPaused(t.db, t.workspaceId, true);
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([]);
    await setSparkPaused(t.db, t.workspaceId, false);
    await appendRunEvent(t.db, lease, waitingOn(0));
    expect(await handQueueToWaitingTurn(t.db, conversationId, runId, [])).toEqual([]);
    expect(await contents(conversationId)).toEqual(['Typed']);
  });
});

describe('a message sent now that the agent cannot take while it waits', () => {
  it('goes to the front of the queue, ahead of what was already waiting', async () => {
    const { conversationId, runId } = await waitingTurn();
    await queued(conversationId, 'First queued');
    await queued(conversationId, 'Second queued');
    for (const content of ['Urgent one', 'Urgent two']) {
      const outcome = await sendNow(t.db, conversationId, { id: randomUUID(), content }, target);
      expect(outcome).toBe('steering');
    }

    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId,
      runId,
      topRunId: runId,
      pollMs: 10,
      append: async () => null,
    });
    inbox.cannotSteer();
    try {
      await expect
        .poll(() => contents(conversationId))
        .toEqual(['Urgent one', 'Urgent two', 'First queued', 'Second queued']);
    } finally {
      await inbox.dispose();
    }
  });
});
