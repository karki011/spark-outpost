import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  claimMemberMessages,
  deliverMemberMessages,
  getMemberMessage,
  noteMessageDelay,
  settleRunMessages,
} from '../src/persistence/member-messages.ts';
import { listQueue } from '../src/persistence/chat-queue.ts';
import { getConversationDetail } from '../src/persistence/conversations.ts';
import type { SteerOutcome } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import type { RunInbox } from '../src/run-store/run-inbox.ts';
import type { MemberInbox } from '../src/workflow/member-inbox.ts';
import { deliveryRecords } from '../src/workflow/delivery-records.ts';
import { drainQueue } from '../src/workflow/queue-drain.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import {
  recordingSender,
  steerSent,
  steerTarget as target,
  steeredTurn,
  watchedInbox,
  type Limits,
  type SteeredChat,
} from './steer-inbox-support.ts';
import { createTestDb, type TestDb } from './support.ts';

let t: TestDb;
const opened: MemberInbox[] = [];

beforeEach(async () => {
  t = await createTestDb();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((inbox) => inbox.dispose()));
  vi.restoreAllMocks();
  await t.cleanup();
});

const runningTurn = () => steeredTurn(t);
const sentNow = (conversationId: string, content?: string) => steerSent(t, conversationId, content);
const inboxOf = (chat: SteeredChat, limits: Limits = {}, store: RunInbox = pgRunStore(t.db)) =>
  watchedInbox(opened, chat, limits, store);
const saved = (id: string) => getMemberMessage(t.db, id);

describe('a steering request answered late', () => {
  it('keeps a yes that arrives while the turn is ending', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 30, answerWaitMs: 5_000 });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    const ending = inbox.dispose();
    requests[0]!.answer(true);
    await ending;

    expect(await saved(id)).toMatchObject({ status: 'delivered', deliveredRunId: chat.runId });
    expect(announced).toEqual(['unanswered', 'delivered']);
  });

  it('goes as the next message when a no arrives while the turn is ending', async () => {
    const chat = await runningTurn();
    const { inbox, announced } = inboxOf(chat, { steerTimeoutMs: 30, answerWaitMs: 5_000 });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    const ending = inbox.dispose();
    requests[0]!.answer(false);
    await ending;

    expect(await saved(id)).toMatchObject({ status: 'queued', delay: 'next_turn' });
    expect((await saved(id))?.handedAt).toBeUndefined();
    expect(announced).not.toContain('interrupting');
  });

  it('still acts on a late answer when saving that the request went unanswered failed', async () => {
    const chat = await runningTurn();
    const forgetful: RunInbox = {
      ...pgRunStore(t.db),
      noteMessageDelay: async () => {
        throw new Error('The write failed.');
      },
    };
    const { inbox } = inboxOf(
      chat,
      { steerTimeoutMs: 30, failAnnouncing: 'unanswered' },
      forgetful,
    );
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(() => requests.length).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 80));

    requests[0]!.answer('later');
    await expect.poll(() => requests.length).toBe(2);
    requests[1]!.answer(true);

    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
  });

  it('still acts on the answer when telling the page it was handed over failed', async () => {
    const chat = await runningTurn();
    const { inbox } = inboxOf(chat, {
      steerNoticeMs: 20,
      steerTimeoutMs: 5_000,
      failAnnouncing: 'handed',
    });
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(() => requests.length).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 80));

    requests[0]!.answer(true);

    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
  });
});

describe('a held message the agent took at the ceiling, saved only when the turn ends', () => {
  it('still says it was held', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);
    await claimMemberMessages(t.db, chat.runId, chat.runId, false);

    await settleRunMessages(t.db, chat.runId, {
      stopped: false,
      handed: [id],
      accepted: [{ id, at: new Date(), overdue: true }],
    });

    expect(await saved(id)).toMatchObject({ status: 'delivered', delay: 'held' });
  });
});

describe('a message whose delivery could only be saved when the turn ends', () => {
  const where = { textOffset: 12, textBefore: 'Reading the', textHeld: 3 };

  it('keeps the place in the reply where the agent got it', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);
    const [message] = await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    const records = deliveryRecords({
      runId: chat.runId,
      deliver: () => Promise.reject(new Error('The write failed.')),
      tell: async () => undefined,
    });
    await records.accepted([message!], where, false);
    await records.settled();

    await settleRunMessages(t.db, chat.runId, {
      stopped: false,
      handed: [id],
      accepted: records.unrecorded(),
    });

    expect(await saved(id)).toMatchObject({ status: 'delivered', ...where });
  });
});

describe('a message still with the agent when its turn is found ended', () => {
  async function endedWithoutSettling(runId: string) {
    await t.db.query(
      `UPDATE runs SET status = 'outcome_unknown', finished_at = now() WHERE id = $1`,
      [runId],
    );
    await t.db.query('DELETE FROM jobs WHERE run_id = $1', [runId]);
  }

  it('is never sent as a new turn, and says delivery could not be confirmed', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);
    await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    await endedWithoutSettling(chat.runId);

    expect(await drainQueue(t.db, chat.conversationId, target)).not.toBe('sent');

    expect(await saved(id)).toMatchObject({ status: 'missed', delay: 'unanswered' });
    expect((await saved(id))?.messageId ?? null).toBeNull();
  });

  it('is not sent on when the turn it was sent to ends and another run still held it', async () => {
    const chat = await runningTurn();
    const { rows } = await t.db.query<{ id: string }>(
      `INSERT INTO runs (id, conversation_id, user_message_id, provider, status, parent_run_id,
         role, route)
       SELECT gen_random_uuid(), conversation_id, user_message_id, provider, 'outcome_unknown',
         id, 'builder', '{}'::jsonb
       FROM runs WHERE id = $1 RETURNING id`,
      [chat.runId],
    );
    const id = await sentNow(chat.conversationId);
    expect(await claimMemberMessages(t.db, rows[0]!.id, chat.runId, true)).toHaveLength(1);

    await settleRunMessages(t.db, chat.runId, { stopped: false });

    expect(await saved(id)).toMatchObject({ status: 'missed', delay: 'unanswered' });
  });

  it('is not marked delivered by a run other than the one it was handed to', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);
    await claimMemberMessages(t.db, chat.runId, chat.runId, false);

    expect(await deliverMemberMessages(t.db, [id], randomUUID())).toEqual([]);

    expect(await saved(id)).toMatchObject({ status: 'queued' });
    expect(await deliverMemberMessages(t.db, [id], chat.runId)).toHaveLength(1);
  });
});

describe('notes the inbox writes about a steering request', () => {
  it('do not add to the time a later message waits behind an unanswered one', async () => {
    const chat = await runningTurn();
    const { inbox } = inboxOf(chat, {
      steerNoticeMs: 20,
      steerTimeoutMs: 100,
      announcingTakesMs: 400,
    });
    const asked: number[] = [];
    inbox.attach(() => {
      asked.push(Date.now());
      return new Promise<SteerOutcome>(() => undefined);
    });
    await sentNow(chat.conversationId, 'First');
    await expect.poll(() => asked.length).toBe(1);
    await sentNow(chat.conversationId, 'Second');

    await expect.poll(() => asked.length, { timeout: 3000 }).toBe(2);

    expect(asked[1]! - asked[0]!).toBeLessThan(350);
  });

  it('say the agent is holding a message once the note can be written, when the first write failed', async () => {
    const chat = await runningTurn();
    const store = pgRunStore(t.db);
    let failures = 1;
    const flaky: RunInbox = {
      ...store,
      noteMessageDelay: (ids, delay) => {
        failures -= 1;
        if (failures >= 0) return Promise.reject(new Error('The write failed.'));
        return store.noteMessageDelay(ids, delay);
      },
    };
    const { inbox, announced } = inboxOf(chat, { holdCeilingMs: 60_000 }, flaky);
    inbox.attach(async () => 'later');
    const id = await sentNow(chat.conversationId);

    await expect.poll(async () => (await saved(id))?.delay).toBe('held');
    await expect.poll(() => announced).toEqual(['held']);
  });
});

describe('a steering request opened as the turn ends', () => {
  it('gets the whole wait for its answer, and a yes in that time is kept', async () => {
    const chat = await runningTurn();
    const store = pgRunStore(t.db);
    let claiming: () => void = () => undefined;
    const startedClaiming = new Promise<void>((resolve) => {
      claiming = resolve;
    });
    const slowToClaim: RunInbox = {
      ...store,
      claimMessages: async (...given) => {
        claiming();
        await new Promise((resolve) => setTimeout(resolve, 200));
        return store.claimMessages(...given);
      },
    };
    const { inbox } = inboxOf(chat, { answerWaitMs: 150 }, slowToClaim);
    inbox.attach(() => new Promise<SteerOutcome>((answer) => setTimeout(() => answer(true), 60)));
    const id = await sentNow(chat.conversationId);
    await startedClaiming;

    await inbox.dispose();

    expect(await saved(id)).toMatchObject({ status: 'delivered', deliveredRunId: chat.runId });
  });
});

describe('the note that a steering request went unanswered', () => {
  it('is written before a late answer is acted on, so it never labels the next hand-over', async () => {
    const chat = await runningTurn();
    const store = pgRunStore(t.db);
    const slowToNote: RunInbox = {
      ...store,
      noteMessageDelay: async (ids, delay) => {
        if (delay === 'unanswered') await new Promise((resolve) => setTimeout(resolve, 100));
        return store.noteMessageDelay(ids, delay);
      },
    };
    const { inbox } = inboxOf(chat, { steerTimeoutMs: 200 }, slowToNote);
    let answer: (outcome: SteerOutcome) => void = () => undefined;
    let asked = 0;
    const detach = inbox.attach(
      () =>
        new Promise<SteerOutcome>((resolve) => {
          asked += 1;
          answer = resolve;
        }),
    );
    const id = await sentNow(chat.conversationId);
    await expect.poll(() => asked).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 220));

    detach();
    answer('later');
    await expect.poll(async () => (await saved(id))?.handedAt).toBeUndefined();
    const taken = await inbox.take();
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(taken).not.toBeNull();
    expect((await saved(id))?.handedAt).toEqual(expect.any(String));
    expect((await saved(id))?.delay).toBe('held');
  });

  it('is not written onto a message that was already released', async () => {
    const chat = await runningTurn();
    const id = await sentNow(chat.conversationId);

    await noteMessageDelay(t.db, [id], 'unanswered');

    expect((await saved(id))?.delay).toBeUndefined();
  });
});

describe('a message sent after the user pressed Stop, while the turn is still closing', () => {
  it('is never handed to the stopping agent and starts the next turn once', async () => {
    const chat = await runningTurn();
    const { inbox } = inboxOf(chat);
    const requests = recordingSender(inbox);
    await stopRun(t.db, chat.runId);
    const id = await sentNow(chat.conversationId);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(requests).toEqual([]);
    await inbox.dispose(true);
    expect(await saved(id)).toBeNull();
    expect((await listQueue(t.db, chat.conversationId)).map((item) => item.id)).toEqual([id]);

    await t.db.query(`UPDATE runs SET status = 'cancelled' WHERE id = $1`, [chat.runId]);
    expect(await drainQueue(t.db, chat.conversationId, target)).toBe('sent');
    expect(await drainQueue(t.db, chat.conversationId, target)).not.toBe('sent');
    const detail = await getConversationDetail(t.db, chat.conversationId);
    expect(detail?.runs.filter((run) => run.userMessageId === id)).toHaveLength(1);
    expect(await listQueue(t.db, chat.conversationId)).toEqual([]);
  });
});

describe('a message the agent accepted when saving that failed', () => {
  async function acceptedUnsaved(failures: number) {
    const chat = await runningTurn();
    let left = failures;
    const store = pgRunStore(t.db);
    const flaky: RunInbox = {
      ...store,
      deliverMessages: (...given) => {
        left -= 1;
        if (left >= 0) return Promise.reject(new Error('The write failed.'));
        return store.deliverMessages(...given);
      },
    };
    const { inbox } = inboxOf(chat, {}, flaky);
    const requests = recordingSender(inbox);
    const id = await sentNow(chat.conversationId);
    await expect.poll(() => requests.length).toBe(1);
    requests[0]!.answer(true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(await saved(id)).toMatchObject({ status: 'queued' });
    expect(requests).toHaveLength(1);
    return { chat, inbox, id };
  }

  async function neverSentAgain(chat: { conversationId: string; runId: string }, id: string) {
    expect(await saved(id)).toMatchObject({ status: 'delivered', deliveredRunId: chat.runId });
    await t.db.query(`UPDATE runs SET status = 'succeeded', finished_at = now() WHERE id = $1`, [
      chat.runId,
    ]);
    await t.db.query('DELETE FROM jobs WHERE run_id = $1', [chat.runId]);
    expect(await drainQueue(t.db, chat.conversationId, target)).not.toBe('sent');
  }

  it('is saved as delivered when the turn ends, and is not sent again', async () => {
    const { chat, inbox, id } = await acceptedUnsaved(1);

    await inbox.dispose();

    await neverSentAgain(chat, id);
  });

  it('is settled as delivered at the time it was accepted when the write never works', async () => {
    const { chat, inbox, id } = await acceptedUnsaved(Number.POSITIVE_INFINITY);
    const acceptedBy = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 150));

    await inbox.dispose();

    await neverSentAgain(chat, id);
    const deliveredAt = Date.parse((await saved(id))!.deliveredAt!);
    expect(deliveredAt).toBeLessThanOrEqual(acceptedBy);
  });
});
