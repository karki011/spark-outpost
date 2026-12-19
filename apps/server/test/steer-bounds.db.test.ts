import { randomUUID } from 'node:crypto';
import { EventType, MEMBER_MESSAGE_ACTIVITY, type RunEvent } from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimNextJob } from '../src/persistence/jobs.ts';
import {
  claimMemberMessages,
  deliverMemberMessages,
  getMemberMessage,
  markMessageSent,
  markUnreadAfterCrash,
  noteMessageDelay,
  setMemberMessageStatus,
} from '../src/persistence/member-messages.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import type { ProviderMessage, SteerOutcome } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import type { RunInbox } from '../src/run-store/run-inbox.ts';
import { openMemberInbox, type MemberInbox } from '../src/workflow/member-inbox.ts';
import { sendNow } from '../src/workflow/queue-drain.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const opened: MemberInbox[] = [];
const target = async () => ({ provider: 'fake' });

beforeEach(async () => {
  t = await createTestDb();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((inbox) => inbox.dispose()));
  vi.restoreAllMocks();
  await t.cleanup();
});

async function runningTurn() {
  const chat = await startChat(t, 'Work');
  const lease = (await claimNextJob(t.db, 30))!;
  await appendRunEvent(t.db, lease, runEvents.started({ runId: chat.runId, threadId: 'chat' }), {
    transition: { status: 'running' },
  });
  return chat;
}

async function sentNow(conversationId: string, content = 'Do it') {
  const id = randomUUID();
  await sendNow(t.db, conversationId, { id, content }, target);
  return id;
}

interface Opened {
  inbox: MemberInbox;
  announced: string[];
}

function inboxOf(
  chat: { conversationId: string; runId: string },
  options: { steerTimeoutMs?: number; steerNoticeMs?: number; holdCeilingMs?: number } = {},
  store: RunInbox = pgRunStore(t.db),
): Opened {
  const announced: string[] = [];
  const inbox = openMemberInbox(store, {
    conversationId: chat.conversationId,
    runId: chat.runId,
    topRunId: chat.runId,
    pollMs: 10,
    ...options,
    append: async (event: RunEvent) => {
      if (event.type === EventType.ACTIVITY_SNAPSHOT) {
        if (event.activityType === MEMBER_MESSAGE_ACTIVITY) {
          announced.push(String(event.content.status));
        }
      }
      return null;
    },
  });
  opened.push(inbox);
  return { inbox, announced };
}

interface Request {
  message: ProviderMessage;
  answer(outcome: SteerOutcome): void;
}

function recordingSender(inbox: MemberInbox): Request[] {
  const requests: Request[] = [];
  inbox.attach(
    (message) =>
      new Promise<SteerOutcome>((answer) => {
        requests.push({ message, answer });
      }),
  );
  return requests;
}

const saved = (id: string) => getMemberMessage(t.db, id);
const text = (request: Request | undefined) => String(request?.message);

describe('the saved status of a message sent to a running turn', () => {
  it('stays queued and handed over until the agent accepts it, then says delivered', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat);
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);

    await expect.poll(() => requests.length).toBe(1);
    const waiting = await saved(id);
    expect(waiting).toMatchObject({ status: 'queued', deliveredAt: null });
    expect(waiting?.handedAt).toEqual(expect.any(String));
    expect(announced).toEqual([]);

    requests[0]!.answer(true);
    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
    expect(await saved(id)).toMatchObject({ deliveredRunId: chat.runId });
    await expect.poll(() => announced).toEqual(['delivered']);
  });

  it('tells the page it was handed over when the agent takes a moment to answer', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { steerNoticeMs: 20, steerTimeoutMs: 5_000 });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);

    await expect.poll(() => announced).toEqual(['handed']);
    expect(await saved(id)).toMatchObject({ status: 'queued' });
    expect((await saved(id))?.delay).toBeUndefined();

    requests[0]!.answer(true);
    await expect.poll(() => announced).toEqual(['handed', 'delivered']);
  });

  it('is claimed by one reader only when two ask at once', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);

    const claims = await Promise.all([
      claimMemberMessages(t.db, chat.runId, chat.runId, false),
      claimMemberMessages(t.db, chat.runId, chat.runId, false),
    ]);

    expect(claims.flat().map((message) => message.id)).toEqual([id]);
  });

  it('is not marked delivered twice, and not at all once it was put back', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);
    await claimMemberMessages(t.db, chat.runId, chat.runId, false);

    expect(await deliverMemberMessages(t.db, [id], chat.runId)).toHaveLength(1);
    expect(await deliverMemberMessages(t.db, [id], chat.runId)).toEqual([]);

    const unclaimed = await sentNow(chat.conversationId, 'Never handed over');
    expect(await deliverMemberMessages(t.db, [unclaimed], chat.runId)).toEqual([]);
    expect(await saved(unclaimed)).toMatchObject({ status: 'queued' });
  });
});

describe('a steering request the agent does not answer', () => {
  it('stops blocking after the timeout, says so, and lets later messages through', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 40 });
    const requests = recordingSender(inbox);
    const first = await sentNow(chat.conversationId, 'First');

    await expect.poll(async () => (await saved(first))?.delay).toBe('unanswered');
    expect(await saved(first)).toMatchObject({ status: 'queued', deliveredAt: null });
    expect(announced).toEqual(['unanswered']);

    const second = await sentNow(chat.conversationId, 'Second');
    await expect.poll(() => requests.length).toBe(2);
    expect(text(requests[1])).toContain('Second');
    expect(text(requests[1])).not.toContain('First');
    requests[1]!.answer(true);
    await expect.poll(async () => (await saved(second))?.status).toBe('delivered');
    expect(await saved(first)).toMatchObject({ status: 'queued' });
  });

  it('never sends the message again while that request is open, and keeps a late yes', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 30 });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);

    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(requests).toHaveLength(1);

    requests[0]!.answer(true);
    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(requests).toHaveLength(1);
    expect(announced).toEqual(['unanswered', 'delivered']);
  });

  it('tries again on the next poll once a late answer says the agent did not take it', async () => {
    const chat = await runningTurn();
    const { inbox } = inboxOf(chat, { steerTimeoutMs: 30 });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);

    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');
    requests[0]!.answer('later');
    await expect.poll(() => requests.length).toBe(2);
    requests[1]!.answer(true);

    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
    expect(requests).toHaveLength(2);
  });

  it('is marked missed when the turn ends, and an answer after that changes nothing', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 30 });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    await inbox.dispose();
    expect(await saved(id)).toMatchObject({ status: 'missed' });

    requests[0]!.answer(true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(await saved(id)).toMatchObject({ status: 'missed', deliveredAt: null });
    expect(announced).toEqual(['unanswered']);
  });

  it('is marked missed on Stop', async () => {
    const chat = await runningTurn();
    const { inbox } = inboxOf(chat, { steerTimeoutMs: 30 });
    recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    await inbox.dispose(true);

    expect(await saved(id)).toMatchObject({ status: 'missed' });
  });

  it('stays missed on Stop when a late refusal is still being settled as Stop arrives', async () => {
    const chat = await runningTurn();
    let asked = 0;
    let release: () => void = () => undefined;
    const slow: RunInbox = {
      ...pgRunStore(t.db),
      childRunsWaiting: () => {
        asked += 1;
        return new Promise<number>((resolve) => {
          release = () => resolve(0);
        });
      },
    };
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 30 }, slow);
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    requests[0]!.answer(false);
    await expect.poll(() => asked).toBe(1);
    const stopped = inbox.dispose(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    release();
    await stopped;
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(await saved(id)).toMatchObject({ status: 'missed' });
    expect(announced).not.toContain('interrupting');
  });

  it('is not moved to the chat queue by a late refusal that Stop overtakes while sub-agents work', async () => {
    const chat = await runningTurn();
    let asked = 0;
    let release: () => void = () => undefined;
    const slow: RunInbox = {
      ...pgRunStore(t.db),
      childRunsWaiting: () => {
        asked += 1;
        return new Promise<number>((resolve) => {
          release = () => resolve(2);
        });
      },
    };
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 30 }, slow);
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    requests[0]!.answer(false);
    await expect.poll(() => asked).toBe(1);
    const stopped = inbox.dispose(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    release();
    await stopped;
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(await saved(id)).toMatchObject({ status: 'missed' });
    expect(announced).not.toContain('queued');
    const queue = await t.db.query('SELECT id FROM chat_queue WHERE conversation_id = $1', [
      chat.conversationId,
    ]);
    expect(queue.rows).toEqual([]);
  });

  it('never moves a message that was accepted or already missed', async () => {
    const chat = await runningTurn();
    const accepted = await sentNow(chat.conversationId, 'Accepted');
    await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    await deliverMemberMessages(t.db, [accepted], chat.runId);
    const gone = await sentNow(chat.conversationId, 'Gone');
    await setMemberMessageStatus(t.db, [gone], 'missed');

    await setMemberMessageStatus(t.db, [accepted], 'missed');
    await setMemberMessageStatus(t.db, [accepted, gone], 'queued');
    await setMemberMessageStatus(t.db, [accepted, gone], 'interrupting');

    expect(await saved(accepted)).toMatchObject({ status: 'delivered' });
    expect((await saved(accepted))?.deliveredAt).toEqual(expect.any(String));
    expect(await saved(gone)).toMatchObject({ status: 'missed' });
  });

  it('lets a message that was stopping the turn be marked missed or put back, and nothing sent', async () => {
    const chat = await runningTurn();
    const stoppingTurn = await sentNow(chat.conversationId, 'Stopping');
    const putBack = await sentNow(chat.conversationId, 'Put back');
    const sent = await sentNow(chat.conversationId, 'Sent');
    await setMemberMessageStatus(t.db, [stoppingTurn, putBack, sent], 'interrupting');
    await markMessageSent(t.db, sent, 'sent', sent);

    await setMemberMessageStatus(t.db, [stoppingTurn, sent], 'missed');
    await setMemberMessageStatus(t.db, [putBack, sent], 'queued');

    expect(await saved(stoppingTurn)).toMatchObject({ status: 'missed' });
    expect(await saved(putBack)).toMatchObject({ status: 'queued' });
    expect(await saved(sent)).toMatchObject({ status: 'sent', messageId: sent });
  });

  it('forgets an unanswered request once the message is released or handed over again, and keeps that it was held', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);
    const claim = () => claimMemberMessages(t.db, chat.runId, chat.runId, false);
    await claim();
    await noteMessageDelay(t.db, [id], 'unanswered');

    await setMemberMessageStatus(t.db, [id], 'queued');
    expect((await saved(id))?.delay).toBeUndefined();

    await noteMessageDelay(t.db, [id], 'unanswered');
    expect((await claim())[0]?.delay).toBeUndefined();

    await noteMessageDelay(t.db, [id], 'held');
    await setMemberMessageStatus(t.db, [id], 'queued');
    expect((await claim())[0]?.delay).toBe('held');
  });

  it('counts the open requests for the watchdog and clears the count when one is answered', async () => {
    const chat = await runningTurn();
    const counts: number[] = [];
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId: chat.conversationId,
      runId: chat.runId,
      topRunId: chat.runId,
      pollMs: 10,
      steerTimeoutMs: 30,
      append: async () => null,
      onSteerWait: (count) => counts.push(count),
    });
    opened.push(inbox);
    const requests = recordingSender(inbox);
    await sentNow(chat.conversationId);

    await expect.poll(() => counts).toEqual([1]);
    requests[0]!.answer(true);
    await expect.poll(() => counts).toEqual([1, 0]);
  });
});

describe('a worker that dies with messages in its inbox', () => {
  it('marks a handed-over message missed and leaves a waiting one queued', async () => {
    const chat = await runningTurn();
    const handed = await sentNow(chat.conversationId, 'Handed over');
    await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    const waiting = await sentNow(chat.conversationId, 'Still waiting');

    await markUnreadAfterCrash(t.db, chat.runId);
    await markUnreadAfterCrash(t.db, chat.runId);

    expect(await saved(handed)).toMatchObject({ status: 'missed' });
    expect(await saved(waiting)).toMatchObject({ status: 'queued' });
  });
});

describe('a message the agent keeps holding back', () => {
  it('says so once after the ceiling and stays queued until the agent takes it', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { holdCeilingMs: 40 });
    let outcome: SteerOutcome = 'later';
    let asked = 0;
    inbox.attach(async () => {
      asked += 1;
      return outcome;
    });
    const id = await sentNow(chat.conversationId);

    await expect.poll(async () => (await saved(id))?.delay).toBe('held');
    expect(await saved(id)).toMatchObject({ status: 'queued' });
    const askedAtCeiling = asked;
    await expect.poll(() => asked).toBeGreaterThan(askedAtCeiling + 1);
    expect(announced).toEqual(['held']);

    outcome = 'overdue';
    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
    expect(await saved(id)).toMatchObject({ delay: 'held' });
    expect(announced).toEqual(['held', 'delivered']);
  });
});
