import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createConversation, sendUserMessage } from '../src/persistence/conversations.ts';
import { claimNextJob, type Lease } from '../src/persistence/jobs.ts';
import {
  claimMemberMessages,
  deferToNextTurn,
  getMemberMessage,
  insertMemberMessage,
  markUnreadAfterCrash,
  settleLeftoversOfStoppedRuns,
  settleRunMessages,
} from '../src/persistence/member-messages.ts';
import {
  newMessage,
  outcomeUnknown,
  step,
  stoppedLeftover,
  type MessageFate,
  type StopKind,
} from '../src/workflow/message-fate.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import { expireLeases } from './interruption-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
});

afterAll(async () => {
  await t.cleanup();
});

const ACCEPTED_SECONDS_AGO = 10;
const READ_SECONDS_AGO = 5;
const STOPPED_SECONDS_AGO = 1;

type Shape = Partial<MessageFate>;

const waiting: Shape[] = [
  {},
  { delay: 'held' },
  { delay: 'next_turn' },
  { handed: true },
  { handed: true, delay: 'held' },
  { handed: true, delay: 'unanswered', unanswered: true },
  { handed: true, unanswered: true, stored: true },
  { handed: true, promptFailed: true },
  { handed: true, acceptedAt: 1 },
  { handed: true, acceptedAt: 1, overdue: true },
  { handed: true, acceptedAt: 1, read: true },
  { handed: true, acceptedAt: 1, promptFailed: true },
];

const recorded: Shape[] = [
  { status: 'delivered', handed: true, acceptedAt: 1, deliveredAt: 1 },
  { status: 'delivered', handed: true, acceptedAt: 1, deliveredAt: 1, delay: 'held' },
  { status: 'delivered', handed: true, acceptedAt: 1, deliveredAt: 1, read: true },
  { status: 'delivered', handed: true, acceptedAt: 1, deliveredAt: 1, promptFailed: true },
  {
    status: 'delivered',
    handed: true,
    acceptedAt: 1,
    deliveredAt: 1,
    promptFailed: true,
    read: true,
  },
  { status: 'missed' },
  { status: 'missed', delay: 'unanswered' },
];

function cases(stops: readonly StopKind[]): MessageFate[] {
  const all: MessageFate[] = [];
  for (const stop of stops) {
    for (const urgency of ['now', 'next'] as const) {
      for (const shape of [...waiting, ...recorded]) {
        all.push({ ...newMessage(urgency), ...shape, stop });
      }
      if (stop === 'spark') all.push({ ...newMessage(urgency), status: 'interrupting', stop });
    }
  }
  return all;
}

const ANY_STOP: readonly StopKind[] = ['none', 'user', 'spark'];

interface Saved {
  id: string;
  runId: string;
  conversationId: string;
  lease: Lease;
}

async function save(fate: MessageFate): Promise<Saved> {
  const conversation = await createConversation(t.db, t.workspaceId, randomUUID());
  const sent = await sendUserMessage(
    t.db,
    conversation.id,
    { id: randomUUID(), content: 'Fix the build' },
    { provider: 'fake' },
  );
  const runId = sent.run.id;
  const lease = (await claimNextJob(t.db, 30))!;
  const id = randomUUID();
  const row = { id, conversationId: conversation.id, runId, body: 'Steer' };
  await insertMemberMessage(t.db, { ...row, urgency: fate.urgency });
  await t.db.query(
    `UPDATE member_messages SET status = $2, delay = $3,
       handed_at = CASE WHEN $4 THEN now() END, handed_run_id = CASE WHEN $4 THEN run_id END,
       delivered_at = CASE WHEN $5 THEN now() - make_interval(secs => $6) END,
       delivered_run_id = CASE WHEN $5 THEN run_id END
     WHERE id = $1`,
    [id, fate.status, fate.delay, fate.handed, fate.deliveredAt !== null, ACCEPTED_SECONDS_AGO],
  );
  if (fate.read) {
    await t.db.query(
      `INSERT INTO run_events (run_id, seq, type, payload, created_at)
       VALUES ($1, (SELECT COALESCE(max(seq), 0) + 1 FROM run_events WHERE run_id = $1),
         'STEP_STARTED', '{}', now() - make_interval(secs => $2))`,
      [runId, READ_SECONDS_AGO],
    );
  }
  if (fate.stop !== 'none') {
    await t.db.query(
      'UPDATE runs SET cancel_requested_at = now() - make_interval(secs => $2) WHERE id = $1',
      [runId, STOPPED_SECONDS_AGO],
    );
  }
  if (fate.stop === 'spark' && fate.status !== 'interrupting') {
    await insertMemberMessage(t.db, {
      ...row,
      id: randomUUID(),
      urgency: 'now',
      status: 'interrupting',
    });
  }
  return { id, runId, conversationId: conversation.id, lease };
}

const shown = (fate: Pick<MessageFate, 'status' | 'handed' | 'delay'>) => ({
  status: fate.status,
  handed: fate.handed,
  delay: fate.delay,
});

async function stored(id: string) {
  const row = await getMemberMessage(t.db, id);
  return { status: row?.status, handed: row?.handedAt !== undefined, delay: row?.delay ?? null };
}

const acceptedAt = () => new Date(Date.now() - ACCEPTED_SECONDS_AGO * 1000);

async function agree(
  given: readonly MessageFate[],
  expected: (fate: MessageFate) => MessageFate,
  act: (saved: Saved, fate: MessageFate) => Promise<unknown>,
) {
  for (const fate of given) {
    const saved = await save(fate);
    await act(saved, fate);
    expect({ given: fate, row: await stored(saved.id) }).toEqual({
      given: fate,
      row: shown(expected(fate)),
    });
  }
  expect(given.length).toBeGreaterThan(0);
}

const settleAsTheInboxDoes = ({ id, runId, lease }: Saved, fate: MessageFate) =>
  settleRunMessages(t.db, runId, {
    stopped: fate.stop !== 'none',
    topRunId: runId,
    unknown: outcomeUnknown(fate) ? [id] : [],
    handed: fate.handed ? [id] : [],
    accepted:
      fate.acceptedAt !== null && fate.status === 'queued'
        ? [{ id, at: acceptedAt(), overdue: fate.overdue }]
        : [],
    lease,
  });

describe('the database decides the same fate as the message-fate model', () => {
  it('when a turn ends', async () => {
    await agree(cases(ANY_STOP), (fate) => step(fate, { type: 'run_end' }), settleAsTheInboxDoes);
  });

  it('when a turn ends for a worker that lost its lease', async () => {
    await agree(
      cases(ANY_STOP).map((fate) => ({ ...fate, lease: false })),
      (fate) => step(fate, { type: 'run_end' }),
      async (saved, fate) => {
        await expireLeases(t, saved.runId);
        await settleAsTheInboxDoes(saved, fate);
      },
    );
  });

  it('when the user presses Stop', async () => {
    await agree(
      cases(['none', 'spark']),
      (fate) => step(fate, { type: 'user_stop' }),
      ({ runId }) => stopRun(t.db, runId),
    );
  });

  it('when a crashed worker’s turn is recovered', async () => {
    await agree(
      cases(ANY_STOP).map((fate) => ({ ...fate, lease: false })),
      (fate) => step(fate, { type: 'crash_recovery' }),
      ({ runId }) => markUnreadAfterCrash(t.db, runId),
    );
  });

  it('when leftovers of an ended turn are looked at', async () => {
    await agree(
      cases(ANY_STOP).map((fate) => ({ ...fate, runEnded: true })),
      stoppedLeftover,
      async ({ runId, conversationId }) => {
        await t.db.query(
          `UPDATE runs SET status = 'cancelled', finished_at = now() WHERE id = $1`,
          [runId],
        );
        await settleLeftoversOfStoppedRuns(t.db, conversationId);
      },
    );
  });

  it('when a worker claims messages', async () => {
    await agree(
      cases(ANY_STOP),
      (fate) => step(fate, { type: 'claimed' }),
      ({ runId, lease }) => claimMemberMessages(t.db, runId, runId, false, lease),
    );
  });

  it('when a worker that lost its lease claims messages', async () => {
    await agree(
      cases(ANY_STOP).map((fate) => ({ ...fate, lease: false })),
      (fate) => step(fate, { type: 'claimed' }),
      async ({ runId, lease }) => {
        await expireLeases(t, runId);
        await claimMemberMessages(t.db, runId, runId, false, lease);
      },
    );
  });

  it('when an agent that cannot be steered leaves a message for the next turn', async () => {
    await agree(
      cases(ANY_STOP),
      (fate) => step(fate, { type: 'deferred' }),
      ({ runId }) => deferToNextTurn(t.db, runId),
    );
  });
});
