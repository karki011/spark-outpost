import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listQueue } from '../src/persistence/chat-queue.ts';
import {
  claimMemberMessages,
  deliverMemberMessages,
  getMemberMessage,
  interruptForMessages,
  markUnreadAfterCrash,
} from '../src/persistence/member-messages.ts';
import type { SteerRequests } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { NO_REPLY_REASONS } from '../src/threads/asks.ts';
import { deliveryPass } from '../src/threads/delivery.ts';
import { openMemberInbox, type MemberInbox } from '../src/workflow/member-inbox.ts';
import { drainQueue, sendNow } from '../src/workflow/queue-drain.ts';
import { stopRun } from '../src/workflow/stop-run.ts';
import {
  askNow,
  fakeTarget,
  finishTurn,
  messageAsk,
  steeredBeforeUpgrade,
  turnsOf,
} from './chat-ask-fixtures.ts';
import {
  parkedInOwnCycle,
  parkedOnBackgroundWork,
  settle,
  stopped,
  works,
  type PromptLoopHarness,
} from './fake-prompt-loop.ts';
import { createTestDb, type TestDb } from './support.ts';
import { emptyChat, turnIn } from './thread-fixtures.ts';

let t: TestDb;
const TEXT = 'Any news?';

beforeEach(async () => {
  t = await createTestDb();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await t.cleanup();
});

interface Turn {
  chat: string;
  runId: string;
  inbox: MemberInbox;
  loop: PromptLoopHarness;
  interrupting: string | null;
}

type OnHandOver = (turn: Turn, handOvers: number) => void;

async function liveTurn(
  onHandOver: OnHandOver,
  interrupted = false,
  park = parkedInOwnCycle,
): Promise<Turn> {
  const chat = await emptyChat(t, 'Billing export');
  const runId = await turnIn(t, chat, 'running');
  let interrupting: string | null = null;
  if (interrupted) {
    interrupting = randomUUID();
    await sendNow(t.db, chat, { id: interrupting, content: 'Stop and do this' }, fakeTarget);
    await t.db.query(`UPDATE member_messages SET status = 'interrupting' WHERE id = $1`, [
      interrupting,
    ]);
  }
  const inbox = openMemberInbox(pgRunStore(t.db), {
    conversationId: chat,
    runId,
    topRunId: runId,
    pollMs: 10,
    append: async () => null,
  });
  let turn: Turn | null = null;
  let handOvers = 0;
  const watched: SteerRequests = {
    attach: (send) =>
      inbox.attach((text, receipt) => {
        handOvers += 1;
        if (turn) onHandOver(turn, handOvers);
        return send(text, receipt);
      }),
  };
  const loop = await park(watched);
  turn = { chat, runId, inbox, loop, interrupting };
  return turn;
}

async function sent(turn: Turn, content = TEXT): Promise<string> {
  const id = randomUUID();
  await sendNow(t.db, turn.chat, { id, content }, fakeTarget);
  return id;
}

const saved = (id: string) => getMemberMessage(t.db, id);
const promptedWith = (turn: Turn) => turn.loop.prompts.filter((text) => text.includes(TEXT));
const drain = (turn: Turn) => drainQueue(t.db, turn.chat, fakeTarget);

async function waitsForNextTurn(id: string) {
  const row = await saved(id);
  expect(row).toMatchObject({ status: 'queued', delay: 'next_turn', deliveredAt: null });
  expect(row?.handedAt).toBeUndefined();
}

async function goesNextOnce(turn: Turn, id: string, ended: 'succeeded' | 'failed') {
  await turn.inbox.dispose();
  await waitsForNextTurn(id);
  expect(promptedWith(turn)).toEqual([]);

  await finishTurn(t, turn.runId, ended);
  expect(await drain(turn)).toBe('sent');
  expect(await saved(id)).toMatchObject({ status: 'sent', messageId: id });
  expect(await drain(turn)).not.toBe('sent');
  expect(await turnsOf(t, turn.chat)).toHaveLength(2);
}

describe('a message accepted for a later prompt that the agent never got', () => {
  it('goes as the next message, once, when the turn ends in a refusal', async () => {
    const turn = await liveTurn(({ loop }) => loop.say(stopped('refusal')));
    const id = await sent(turn);

    expect(await turn.loop.ended).toBe('refusal');

    await goesNextOnce(turn, id, 'succeeded');
  });

  it('goes as the next message, once, when the turn stops at its token limit', async () => {
    const turn = await liveTurn(({ loop }) => loop.say(stopped('max_tokens')));
    const id = await sent(turn);

    expect(await turn.loop.ended).toBe('max_tokens');

    await goesNextOnce(turn, id, 'succeeded');
  });

  it('goes as the next message, once, when the agent process exits', async () => {
    const turn = await liveTurn(({ loop }) => loop.exit(new Error('The agent exited.')));
    const id = await sent(turn);

    await expect(turn.loop.ended).rejects.toThrow('The agent exited.');

    await goesNextOnce(turn, id, 'failed');
  });

  it('stays delivered and is never sent again once the agent was prompted with it', async () => {
    const turn = await liveTurn(() => undefined);
    const id = await sent(turn);

    await expect.poll(() => promptedWith(turn)).toHaveLength(1);
    await expect.poll(async () => (await saved(id))?.status).toBe('delivered');
    turn.loop.busy(false);
    turn.loop.say(stopped('refusal'));
    expect(await turn.loop.ended).toBe('refusal');
    await turn.inbox.dispose();
    await finishTurn(t, turn.runId, 'succeeded');

    expect(await saved(id)).toMatchObject({ status: 'delivered' });
    expect(await drain(turn)).not.toBe('sent');
    expect(promptedWith(turn)).toHaveLength(1);
  });

  it('tells two messages with the same text apart: the prompted one stays, the other goes next', async () => {
    const turn = await liveTurn(({ loop }, handOvers) => {
      if (handOvers === 2) loop.say(stopped('refusal'));
    });
    const prompted = await sent(turn);
    await expect.poll(async () => (await saved(prompted))?.status).toBe('delivered');
    turn.loop.say(stopped('end_turn'));
    await settle();
    turn.loop.say(works);
    await settle();

    const unprompted = await sent(turn);
    expect(await turn.loop.ended).toBe('refusal');
    await turn.inbox.dispose();

    expect(await saved(prompted)).toMatchObject({ status: 'delivered' });
    await waitsForNextTurn(unprompted);
    expect(promptedWith(turn)).toHaveLength(1);
    await finishTurn(t, turn.runId, 'succeeded');
    expect(await drain(turn)).toBe('sent');
    expect(await saved(unprompted)).toMatchObject({ status: 'sent' });
    expect(await saved(prompted)).toMatchObject({ status: 'delivered' });
    expect(await drain(turn)).not.toBe('sent');
  });
});

describe('Stop after a message was accepted and before the agent was prompted with it', () => {
  async function missedAndHeld(turn: Turn, id: string) {
    expect(await saved(id)).toMatchObject({ status: 'missed', deliveredAt: null });
    expect(promptedWith(turn)).toEqual([]);
    await finishTurn(t, turn.runId, 'cancelled');
    expect(await drain(turn)).not.toBe('sent');
    expect(await saved(id)).toMatchObject({ status: 'missed' });
    expect(await turnsOf(t, turn.chat)).toHaveLength(1);
  }

  it('marks it missed when the loop ends before the inbox closes', async () => {
    const turn = await liveTurn(({ loop }) => loop.abort());
    const id = await sent(turn);

    expect(await turn.loop.ended).toBe('cancelled');
    await turn.inbox.dispose(true);

    await missedAndHeld(turn, id);
  });

  it('marks it missed, and prompts nothing, when the inbox closes before the loop ends', async () => {
    let closing: Promise<void> = Promise.resolve();
    const turn = await liveTurn(({ inbox }) => {
      closing = inbox.dispose(true);
    });
    const id = await sent(turn);
    await expect.poll(async () => (await saved(id))?.status).toBe('missed');
    await closing;
    turn.loop.abort();
    turn.loop.say(stopped('cancelled'));

    expect(await turn.loop.ended).toBe('cancelled');

    await missedAndHeld(turn, id);
  });

  async function followsTheInterruptingMessage(turn: Turn, id: string) {
    await waitsForNextTurn(id);
    expect(promptedWith(turn)).toEqual([]);
    await finishTurn(t, turn.runId, 'cancelled');

    expect(await drain(turn)).toBe('sent');
    expect(await saved(turn.interrupting!)).toMatchObject({ status: 'sent' });
    await waitsForNextTurn(id);
    await finishTurn(t, (await turnsOf(t, turn.chat))[1]!.id, 'succeeded');
    expect(await drain(turn)).toBe('sent');
    expect(await saved(id)).toMatchObject({ status: 'sent', messageId: id });
    await finishTurn(t, (await turnsOf(t, turn.chat))[2]!.id, 'succeeded');
    expect(await drain(turn)).not.toBe('sent');
    expect(await turnsOf(t, turn.chat)).toHaveLength(3);
  }

  it('sends it once after the message Spark stopped the turn for, when the loop ends first', async () => {
    const turn = await liveTurn(({ loop }) => loop.abort(), true);
    const id = await sent(turn);

    expect(await turn.loop.ended).toBe('cancelled');
    await turn.inbox.dispose(true);

    await followsTheInterruptingMessage(turn, id);
  });

  it('sends it once after the message Spark stopped the turn for, when the inbox closes first', async () => {
    let closing: Promise<void> = Promise.resolve();
    const turn = await liveTurn(({ inbox }) => {
      closing = inbox.dispose(true);
    }, true);
    const id = await sent(turn);
    await expect.poll(async () => (await saved(id))?.delay).toBe('next_turn');
    await closing;
    turn.loop.abort();
    turn.loop.say(stopped('cancelled'));
    expect(await turn.loop.ended).toBe('cancelled');

    await followsTheInterruptingMessage(turn, id);
  });
});

async function askedOf(turn: Pick<Turn, 'chat' | 'runId'>): Promise<string> {
  const from = { id: await emptyChat(t, 'Orders API'), title: 'Orders API' };
  const id = await messageAsk(t, from, turn.chat, TEXT, true);
  await steeredBeforeUpgrade(t, id, turn.runId);
  return id;
}

async function endsAsUnknownWithoutAnotherSend(chat: string, id: string) {
  expect(await saved(id)).toMatchObject({ status: 'missed', delay: 'unanswered' });
  expect((await askNow(t, id)).deliveredAs).toBeNull();
  await deliveryPass(t.db, fakeTarget);
  await deliveryPass(t.db, fakeTarget);

  expect(await listQueue(t.db, chat)).toEqual([]);
  expect(await askNow(t, id)).toMatchObject({
    deliveredAs: null,
    state: 'no_reply',
    noReplyReason: NO_REPLY_REASONS.unknown,
  });
  expect(await drainQueue(t.db, chat, fakeTarget)).not.toBe('sent');
  expect(await turnsOf(t, chat)).toHaveLength(1);
}

describe('a prompt request the agent connection rejects', () => {
  const hungUp = new Error('The agent hung up.');

  async function rejectedTurn(park = parkedInOwnCycle): Promise<{
    turn: Turn;
    failure: Promise<unknown>;
  }> {
    const turn = await liveTurn(({ loop }) => loop.refusePrompts(hungUp), false, park);
    return { turn, failure: turn.loop.ended.catch((error: unknown) => error) };
  }

  it('leaves the user’s message missed, to send again, and sends nothing on its own', async () => {
    const { turn, failure } = await rejectedTurn();
    const id = await sent(turn);

    expect(await failure).toBe(hungUp);
    await turn.inbox.dispose();

    expect(await saved(id)).toMatchObject({ status: 'missed' });
    await finishTurn(t, turn.runId, 'failed');
    expect(await drain(turn)).not.toBe('sent');
    expect(await saved(id)).toMatchObject({ status: 'missed', messageId: null });
    expect(await turnsOf(t, turn.chat)).toHaveLength(1);
  });

  it('does not leave a message from another chat marked as steered, and never sends it again', async () => {
    const { turn, failure } = await rejectedTurn(parkedOnBackgroundWork);
    const id = await askedOf(turn);

    expect(await failure).toBe(hungUp);
    await turn.inbox.dispose();
    await finishTurn(t, turn.runId, 'failed');

    await endsAsUnknownWithoutAnotherSend(turn.chat, id);
  });
});

describe('a message from another chat whose steering request is still open when the turn ends', () => {
  it('ends as unknown for its sender instead of being sent a second time', async () => {
    const chat = await emptyChat(t, 'Billing export');
    const runId = await turnIn(t, chat, 'running');
    const inbox = openMemberInbox(pgRunStore(t.db), {
      conversationId: chat,
      runId,
      topRunId: runId,
      pollMs: 10,
      steerTimeoutMs: 30,
      answerWaitMs: 20,
      append: async () => null,
    });
    inbox.attach(() => new Promise(() => undefined));
    const id = await askedOf({ chat, runId });
    await expect.poll(async () => (await saved(id))?.delay).toBe('unanswered');

    await inbox.dispose();
    await finishTurn(t, runId, 'succeeded');

    await endsAsUnknownWithoutAnotherSend(chat, id);
  });
});

describe('a message from another chat that a worker had handed over when it crashed', () => {
  it('ends as unknown for its sender instead of being sent a second time', async () => {
    const chat = await emptyChat(t, 'Billing export');
    const runId = await turnIn(t, chat, 'running');
    const id = await askedOf({ chat, runId });
    expect(await claimMemberMessages(t.db, runId, runId, false)).toHaveLength(1);

    await markUnreadAfterCrash(t.db, runId);
    await finishTurn(t, runId, 'failed');

    await endsAsUnknownWithoutAnotherSend(chat, id);
  });
});

describe('a message from another chat the agent took, whose delivery was never marked on the ask', () => {
  it('is marked by the next pass, so its sender gets an answer instead of waiting for ever', async () => {
    const chat = await emptyChat(t, 'Billing export');
    const runId = await turnIn(t, chat, 'running');
    const id = await askedOf({ chat, runId });
    await claimMemberMessages(t.db, runId, runId, false);
    expect(await deliverMemberMessages(t.db, [id], runId)).toHaveLength(1);
    expect((await askNow(t, id)).deliveredAs).toBeNull();
    await finishTurn(t, runId, 'succeeded');

    await deliveryPass(t.db, fakeTarget);

    const ask = await askNow(t, id);
    expect(ask.deliveredAs).toBe('steer');
    expect(ask.state).not.toBe('waiting');
    expect(await turnsOf(t, chat)).toHaveLength(1);
  });
});

describe('a message bound to a turn after that turn last looked for messages', () => {
  async function boundLate(chat: string): Promise<string> {
    const id = randomUUID();
    expect(await sendNow(t.db, chat, { id, content: TEXT }, fakeTarget)).toBe('steering');
    return id;
  }

  it('is missed and starts no turn when the user stopped that turn', async () => {
    const chat = await emptyChat(t, 'Billing export');
    const runId = await turnIn(t, chat, 'running');
    const id = await boundLate(chat);
    await stopRun(t.db, runId);
    await finishTurn(t, runId, 'cancelled');

    expect(await drainQueue(t.db, chat, fakeTarget)).not.toBe('sent');

    expect(await saved(id)).toMatchObject({ status: 'missed', messageId: null });
    expect(await turnsOf(t, chat)).toHaveLength(1);
  });

  it('still goes next, once, after the message Spark stopped the turn for', async () => {
    const chat = await emptyChat(t, 'Billing export');
    const runId = await turnIn(t, chat, 'running');
    const interrupting = await boundLate(chat);
    expect(await interruptForMessages(t.db, [interrupting], runId)).toBe(true);
    const id = await boundLate(chat);
    await finishTurn(t, runId, 'cancelled');

    expect(await drainQueue(t.db, chat, fakeTarget)).toBe('sent');
    expect(await saved(interrupting)).toMatchObject({ status: 'sent' });
    expect(await saved(id)).toMatchObject({ status: 'queued', delay: 'next_turn' });
    await finishTurn(t, (await turnsOf(t, chat))[1]!.id, 'succeeded');
    expect(await drainQueue(t.db, chat, fakeTarget)).toBe('sent');
    expect(await saved(id)).toMatchObject({ status: 'sent', messageId: id });
    expect(await turnsOf(t, chat)).toHaveLength(3);
  });
});

describe('a message from another chat accepted for a later prompt that the agent never got', () => {
  it('starts the next turn as that chat’s message, once, when the turn ends without Stop', async () => {
    const turn = await liveTurn(
      ({ loop }) => loop.say(stopped('refusal')),
      false,
      parkedOnBackgroundWork,
    );
    const id = await askedOf(turn);

    expect(await turn.loop.ended).toBe('refusal');
    await turn.inbox.dispose();

    expect(promptedWith(turn)).toEqual([]);
    expect(await askNow(t, id)).toMatchObject({ deliveredAs: null, state: 'waiting' });
    await waitsForNextTurn(id);
    await finishTurn(t, turn.runId, 'succeeded');
    expect(await drain(turn)).toBe('sent');

    const turns = await turnsOf(t, turn.chat);
    expect(turns).toHaveLength(2);
    expect(turns[1]).toMatchObject({ source: 'chat', user_message_id: id });
    expect(await askNow(t, id)).toMatchObject({ deliveredAs: 'turn', runId: turns[1]!.id });
    await deliveryPass(t.db, fakeTarget);
    expect(await drain(turn)).not.toBe('sent');
    expect(await turnsOf(t, turn.chat)).toHaveLength(2);
  });

  it('returns to the chat queue, once, where the stop holds it, when the turn ends by Stop', async () => {
    const turn = await liveTurn(({ loop }) => loop.abort(), false, parkedOnBackgroundWork);
    const id = await askedOf(turn);

    expect(await turn.loop.ended).toBe('cancelled');
    await turn.inbox.dispose(true);

    expect(promptedWith(turn)).toEqual([]);
    expect(await saved(id)).toMatchObject({ status: 'missed' });
    expect((await askNow(t, id)).deliveredAs).toBeNull();
    await finishTurn(t, turn.runId, 'cancelled');
    await deliveryPass(t.db, fakeTarget);
    await deliveryPass(t.db, fakeTarget);

    expect((await listQueue(t.db, turn.chat)).map((item) => item.id)).toEqual([id]);
    expect(await saved(id)).toBeNull();
    expect(await askNow(t, id)).toMatchObject({ deliveredAs: null, runId: null, state: 'waiting' });
    expect(await turnsOf(t, turn.chat)).toHaveLength(1);
  });
});
