import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimNextJob, type Lease } from '../src/persistence/jobs.ts';
import {
  claimMemberMessages,
  deliverMemberMessages,
  getMemberMessage,
  returnUnprompted,
} from '../src/persistence/member-messages.ts';
import { appendRunEvent } from '../src/persistence/run-events.ts';
import type { SteerRequests } from '../src/providers/provider.ts';
import { pgRunStore } from '../src/run-store/pg-run-store.ts';
import { openMemberInbox, type MemberInbox } from '../src/workflow/member-inbox.ts';
import { drainQueue, sendNow } from '../src/workflow/queue-drain.ts';
import { runEvents } from '../src/workflow/run-events.ts';
import {
  parkedInOwnCycle,
  stopped,
  type PromptLoopHarness,
  type SessionMessage,
} from './fake-prompt-loop.ts';
import { createTestDb, startChat, type TestDb } from './support.ts';

let t: TestDb;
const target = async () => ({ provider: 'fake' });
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
  conversationId: string;
  runId: string;
  lease: Lease;
  inbox: MemberInbox;
  loop: PromptLoopHarness;
  id: string;
}

type Ending = (loop: PromptLoopHarness) => void;

async function turnEndingAsItAccepts(end: Ending): Promise<Turn> {
  const chat = await startChat(t, 'Work');
  const lease = (await claimNextJob(t.db, 30))!;
  const identity = { runId: chat.runId, threadId: chat.conversationId };
  await appendRunEvent(t.db, lease, runEvents.started(identity), {
    transition: { status: 'running' },
  });
  const inbox = openMemberInbox(pgRunStore(t.db), {
    conversationId: chat.conversationId,
    runId: chat.runId,
    topRunId: chat.runId,
    pollMs: 10,
    append: async () => null,
  });
  let loop: PromptLoopHarness | null = null;
  const endingOnArrival: SteerRequests = {
    attach: (send) =>
      inbox.attach((text) => {
        if (loop) end(loop);
        return send(text);
      }),
    handBack: (text) => inbox.handBack!(text),
  };
  loop = await parkedInOwnCycle(endingOnArrival);
  const id = randomUUID();
  await sendNow(t.db, chat.conversationId, { id, content: TEXT }, target);
  return { ...chat, lease, inbox, loop, id };
}

const say = (message: SessionMessage): Ending => {
  return (loop) => loop.say(message);
};

const saved = (id: string) => getMemberMessage(t.db, id);
const promptedWith = (turn: Turn) => turn.loop.prompts.filter((text) => text.includes(TEXT));

async function endRun(turn: Turn, status: 'succeeded' | 'failed') {
  const identity = { runId: turn.runId, threadId: turn.conversationId };
  const event =
    status === 'succeeded'
      ? runEvents.finished(identity)
      : runEvents.error('The agent exited.', 'agent_exited');
  await appendRunEvent(t.db, turn.lease, event, { transition: { status } });
}

async function goesAsNextMessage(turn: Turn, status: 'succeeded' | 'failed') {
  await turn.inbox.dispose();
  expect(await saved(turn.id)).toMatchObject({
    status: 'queued',
    delay: 'next_turn',
    deliveredAt: null,
  });
  expect((await saved(turn.id))?.handedAt).toBeUndefined();
  expect(promptedWith(turn)).toEqual([]);

  await endRun(turn, status);
  expect(await drainQueue(t.db, turn.conversationId, target)).toBe('sent');
  expect(await saved(turn.id)).toMatchObject({ status: 'sent', messageId: turn.id });
  expect(await drainQueue(t.db, turn.conversationId, target)).toBe('busy');
}

describe('a message the idle inbox accepted that the agent was never prompted with', () => {
  it('goes as the next message when the turn ends in a refusal', async () => {
    const turn = await turnEndingAsItAccepts(say(stopped('refusal')));

    expect(await turn.loop.ended).toBe('refusal');

    await goesAsNextMessage(turn, 'succeeded');
  });

  it('goes as the next message when the turn stops at its token limit', async () => {
    const turn = await turnEndingAsItAccepts(say(stopped('max_tokens')));

    expect(await turn.loop.ended).toBe('max_tokens');

    await goesAsNextMessage(turn, 'succeeded');
  });

  it('goes as the next message when the agent process exits', async () => {
    const turn = await turnEndingAsItAccepts((loop) => loop.exit(new Error('The agent exited.')));

    await expect(turn.loop.ended).rejects.toThrow('The agent exited.');

    await goesAsNextMessage(turn, 'failed');
  });

  it('is missed on Stop, offered as Send again, and starts no turn', async () => {
    const turn = await turnEndingAsItAccepts((loop) => loop.abort());

    expect(await turn.loop.ended).toBe('cancelled');
    await turn.inbox.dispose(true);

    expect(await saved(turn.id)).toMatchObject({ status: 'missed', deliveredAt: null });
    expect(promptedWith(turn)).toEqual([]);
    const identity = { runId: turn.runId, threadId: turn.conversationId };
    await appendRunEvent(t.db, turn.lease, runEvents.cancelled(identity), {
      transition: { status: 'cancelled' },
    });
    expect(await drainQueue(t.db, turn.conversationId, target)).not.toBe('sent');
    expect(await saved(turn.id)).toMatchObject({ status: 'missed' });
  });

  it('is left alone when the agent was prompted with it', async () => {
    const turn = await turnEndingAsItAccepts(() => undefined);

    await expect.poll(() => promptedWith(turn)).toHaveLength(1);
    turn.loop.busy(false);
    turn.loop.say(stopped('refusal'));
    expect(await turn.loop.ended).toBe('refusal');
    await turn.inbox.dispose();

    expect(await saved(turn.id)).toMatchObject({ status: 'delivered' });
    expect(promptedWith(turn)).toHaveLength(1);
  });
});

describe('handing back a delivered message', () => {
  it('only moves a message this run delivered, and only once', async () => {
    const chat = await startChat(t, 'Work');
    const id = randomUUID();
    await sendNow(t.db, chat.conversationId, { id, content: TEXT }, target);
    expect(await returnUnprompted(t.db, [id], chat.runId)).toEqual([]);

    await claimMemberMessages(t.db, chat.runId, chat.runId, false);
    await deliverMemberMessages(t.db, [id], chat.runId);
    expect(await returnUnprompted(t.db, [id], randomUUID())).toEqual([]);
    expect(await saved(id)).toMatchObject({ status: 'delivered' });

    expect(await returnUnprompted(t.db, [id], chat.runId)).toEqual([id]);
    expect(await returnUnprompted(t.db, [id], chat.runId)).toEqual([]);
    expect(await saved(id)).toMatchObject({ status: 'queued', delay: 'next_turn' });
  });
});
