import { randomUUID } from 'node:crypto';
import { EventType, MEMBER_MESSAGE_ACTIVITY, type RunEvent } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimNextJob, type Lease } from '../src/persistence/jobs.ts';
import {
  claimMemberMessages,
  deferToNextTurn,
  getMemberMessage,
} from '../src/persistence/member-messages.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { openLateInbox, withLateInbox } from '../src/workflow/late-inbox.ts';
import { openMemberInbox } from '../src/workflow/member-inbox.ts';
import { drainQueue, sendNow } from '../src/workflow/queue-drain.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const target = async () => ({ provider: 'fake' });

beforeEach(async () => {
  t = await createTestDb();
});

afterEach(async () => {
  await t.cleanup();
});

interface Turn {
  conversationId: string;
  runId: string;
  lease: Lease;
}

async function runningTurn(): Promise<Turn> {
  const chat = await startChat(t, 'Work');
  const lease = (await claimNextJob(t.db, 30))!;
  const identity = { runId: chat.runId, threadId: chat.conversationId };
  await appendRunEvent(t.db, lease, runEvents.started(identity), {
    transition: { status: 'running' },
  });
  return { ...chat, lease };
}

async function sentNow(conversationId: string, content = 'Do it') {
  const id = randomUUID();
  expect(await sendNow(t.db, conversationId, { id, content }, target)).toBe('steering');
  return id;
}

function announcements() {
  const seen: Array<{ ids: unknown; status: unknown }> = [];
  const append = async (event: RunEvent) => {
    if (event.type === EventType.ACTIVITY_SNAPSHOT) {
      if (event.activityType === MEMBER_MESSAGE_ACTIVITY) {
        seen.push({ ids: event.content.ids, status: event.content.status });
      }
    }
    return null;
  };
  return { seen, append };
}

const saved = (id: string) => getMemberMessage(t.db, id);

describe('a message sent to a live run that has no agent to hand it to', () => {
  it('is saved as waiting for the next turn, announced once, and starts that turn when the run ends', async () => {
    const turn = await runningTurn();
    const { seen, append } = announcements();
    const late = openLateInbox(pgRunStore(t.db), { topRunId: turn.runId, pollMs: 10, append });
    const id = await sentNow(turn.conversationId);

    await expect.poll(async () => (await saved(id))?.delay).toBe('next_turn');
    expect(await saved(id)).toMatchObject({ status: 'queued', deliveredAt: null });
    await new Promise((resolve) => setTimeout(resolve, 60));
    await late.dispose();
    expect(seen).toEqual([{ ids: [id], status: 'next_turn' }]);

    expect(await drainQueue(t.db, turn.conversationId, target)).toBe('busy');
    const identity = { runId: turn.runId, threadId: turn.conversationId };
    await appendRunEvent(t.db, turn.lease, runEvents.finished(identity), {
      transition: { status: 'succeeded' },
    });
    expect(await drainQueue(t.db, turn.conversationId, target)).toBe('sent');
    expect(await saved(id)).toMatchObject({ status: 'sent', messageId: id });
    expect(await drainQueue(t.db, turn.conversationId, target)).toBe('busy');
  });

  it('catches a message that arrives just before the window closes', async () => {
    const turn = await runningTurn();
    const { seen, append } = announcements();
    const options = { topRunId: turn.runId, pollMs: 60_000, append };

    const id = await withLateInbox(pgRunStore(t.db), options, async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return sentNow(turn.conversationId);
    });

    expect(await saved(id)).toMatchObject({ status: 'queued', delay: 'next_turn' });
    expect(seen).toEqual([{ ids: [id], status: 'next_turn' }]);
  });

  it('tells the page on a later poll when the first announcement could not be written', async () => {
    const turn = await runningTurn();
    const { seen, append } = announcements();
    let failures = 1;
    const flaky = async (event: RunEvent) => {
      failures -= 1;
      if (failures >= 0) throw new Error('The write failed.');
      return append(event);
    };
    const late = openLateInbox(pgRunStore(t.db), {
      topRunId: turn.runId,
      pollMs: 10,
      append: flaky,
    });
    const id = await sentNow(turn.conversationId);

    await expect.poll(() => seen).toEqual([{ ids: [id], status: 'next_turn' }]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    await late.dispose();
    expect(seen).toEqual([{ ids: [id], status: 'next_turn' }]);
  });

  it('tells the page as the window closes when no poll could', async () => {
    const turn = await runningTurn();
    const { seen, append } = announcements();
    let failing = true;
    const flaky = async (event: RunEvent) => {
      if (failing) throw new Error('The write failed.');
      return append(event);
    };
    const id = await sentNow(turn.conversationId);
    const options = { topRunId: turn.runId, pollMs: 60_000, append: flaky };
    const late = openLateInbox(pgRunStore(t.db), options);
    await expect.poll(async () => (await saved(id))?.delay).toBe('next_turn');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen).toEqual([]);

    failing = false;
    await late.dispose();

    expect(seen).toEqual([{ ids: [id], status: 'next_turn' }]);
  });

  it('leaves alone a message already handed to an agent, and one for another run', async () => {
    const turn = await runningTurn();
    const handed = await sentNow(turn.conversationId, 'Handed over');
    await claimMemberMessages(t.db, turn.runId, turn.runId, false);
    const other = await runningTurn();
    const elsewhere = await sentNow(other.conversationId, 'Another chat');

    expect(await deferToNextTurn(t.db, turn.runId)).toEqual({ nextTurn: [], missed: [] });

    expect((await saved(handed))?.delay).toBeUndefined();
    expect((await saved(elsewhere))?.delay).toBeUndefined();
  });

  it('is still taken by the agent itself when it starts later in the same run', async () => {
    const turn = await runningTurn();
    const id = await sentNow(turn.conversationId);
    expect(await deferToNextTurn(t.db, turn.runId)).toEqual({ nextTurn: [id], missed: [] });
    expect(await deferToNextTurn(t.db, turn.runId)).toEqual({ nextTurn: [], missed: [] });

    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId: turn.conversationId,
      runId: turn.runId,
      topRunId: turn.runId,
      pollMs: 10,
      append: async () => null,
    });
    let answer!: (taken: boolean) => void;
    const acceptance = new Promise<boolean>((resolve) => (answer = resolve));
    inbox.attach(() => acceptance);
    try {
      await expect.poll(async () => (await saved(id))?.handedAt).toEqual(expect.any(String));
      expect((await saved(id))?.delay).toBeUndefined();
      answer(true);
      await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
    } finally {
      await inbox.dispose();
    }
  });

  it('is not offered to a Spark step again once it waits for the next turn', async () => {
    const turn = await runningTurn();
    const id = await sentNow(turn.conversationId);
    await deferToNextTurn(t.db, turn.runId);

    expect(await claimMemberMessages(t.db, randomUUID(), turn.runId, true)).toEqual([]);
    expect(await saved(id)).toMatchObject({ status: 'queued', delay: 'next_turn' });
  });
});
