import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMemberMessage } from '../src/persistence/member-messages.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import type { RunInbox } from '../src/run-store/run-inbox.ts';
import type { MemberInbox } from '../src/workflow/member-inbox.ts';
import { drainQueue } from '../src/workflow/queue-drain.ts';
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
