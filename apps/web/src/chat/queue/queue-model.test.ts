import { describe, expect, it } from 'vitest';
import type { QueuedMessage } from '@spark-outpost/contracts';
import {
  authorTag,
  canEdit,
  canSendNow,
  inOrder,
  movedIds,
  pausedTag,
  queueMode,
  queueNote,
  queuedItem,
  stripNote,
} from './queue-model.ts';

function item(id: string, position: number): QueuedMessage {
  return { id, content: id, position, continueRunId: null, createdAt: '2026-10-02T10:00:00Z' };
}

const items = [item('a', 1), item('b', 2), item('c', 3)];

const KNOWN = [{ name: 'context' }];

describe('queue model', () => {
  it('waits while a turn runs, sends next after a success, and pauses after a stop or failure', () => {
    expect(queueMode(0, [{ status: 'cancelled' }], false)).toBe('waiting');
    expect(queueMode(null, [], false)).toBe('next');
    expect(queueMode(null, [{ status: 'failed' }, { status: 'succeeded' }], false)).toBe('next');
    expect(queueMode(null, [{ status: 'cancelled' }], false)).toBe('paused');
    expect(queueMode(null, [{ status: 'failed' }], false)).toBe('paused');
  });

  it('holds the queue while Spark is paused, once the running turn has ended', () => {
    expect(queueMode(0, [{ status: 'running' }], true)).toBe('waiting');
    expect(queueMode(null, [{ status: 'succeeded' }], true)).toBe('held');
    expect(queueNote('held', 1)).toBe('Held while Spark is paused. Send one now to go on.');
  });

  it('says when queued messages go', () => {
    expect(queueNote('waiting', 1)).toBe('Sends when this turn ends');
    expect(queueNote('waiting', 3)).toBe('Send in order when this turn ends');
    expect(queueNote('paused', 2)).toMatch(/^Paused because the last turn stopped/);
  });

  it('keeps saying what a Stop paused, also once later turns go on', () => {
    const paused = { ...item('a', 1), paused: true };
    const resume = 'Paused because you stopped a turn. Send one now to go on.';
    expect(stripNote('waiting', [paused])).toBe(resume);
    expect(stripNote('next', [paused])).toBe(resume);
    expect(stripNote('agent-waits', [paused])).toBe(resume);
    expect(stripNote('waiting', [paused, item('b', 2)])).toBe(
      'Sends when this turn ends · 1 paused',
    );
    expect(stripNote('agent-waits', [paused, item('b', 2)])).toBe(
      'Sends to the agent while it waits · 1 paused',
    );
    expect(stripNote('paused', [paused])).toMatch(/^Paused because the last turn stopped/);
    expect(pausedTag(paused, 'waiting')).toBe('Paused');
    expect(pausedTag(paused, 'paused')).toBeNull();
    expect(pausedTag(item('b', 2), 'waiting')).toBeNull();
  });

  it('moves one message up or down and refuses to move past either end', () => {
    expect(movedIds(items, 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movedIds(items, 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(movedIds(items, 'a', -1)).toBeNull();
    expect(movedIds(items, 'c', 1)).toBeNull();
    expect(movedIds(items, 'missing', 1)).toBeNull();
  });

  it('reorders by id, renumbers positions and drops ids that are gone', () => {
    expect(inOrder(items, ['c', 'gone', 'a', 'b'])).toEqual([
      { ...items[2], position: 1 },
      { ...items[0], position: 2 },
      { ...items[1], position: 3 },
    ]);
  });

  it('lets the user edit their own queued message and not a message from another chat', () => {
    expect(canEdit(item('a', 1))).toBe(true);
    expect(canEdit({ ...item('a', 1), origin: 'chat' })).toBe(false);
    expect(canEdit({ ...item('a', 1), origin: 'workflow' })).toBe(false);
    expect(authorTag({ ...item('a', 1), origin: 'workflow' })).toBe('Workflow report');
    expect(canSendNow(item('a', 1), 'waiting', KNOWN)).toBe(true);
    expect(canSendNow({ ...item('a', 1), origin: 'chat' }, 'waiting', KNOWN)).toBe(false);
  });

  it('keeps a command for the end of the turn, since no agent runs one in the middle', () => {
    const command = { ...item('a', 1), content: '/context' };
    expect(canSendNow(command, 'waiting', KNOWN)).toBe(false);
    expect(canSendNow(command, 'agent-waits', KNOWN)).toBe(false);
    expect(canSendNow(command, 'paused', KNOWN)).toBe(true);
    expect(canSendNow({ ...command, content: '/tmp is full' }, 'waiting', KNOWN)).toBe(true);
    expect(canSendNow({ ...command, content: '/plan add search' }, 'waiting', [])).toBe(false);
    expect(canSendNow({ ...command, content: '/clear' }, 'waiting', [])).toBe(false);
    expect(stripNote('agent-waits', [command], false, KNOWN)).toBe('Sends when this turn ends');
    expect(stripNote('agent-waits', [item('b', 1), command], false, KNOWN)).toBe(
      'Sends to the agent while it waits',
    );
  });

  it('adds a new message after the last one', () => {
    expect(queuedItem('d', 'next', items)).toMatchObject({ id: 'd', content: 'next', position: 4 });
    expect(queuedItem('d', 'first', [])).toMatchObject({ position: 1 });
  });

  it('names who wrote a queued message, and keeps retries read-only', () => {
    const own = item('a', 1);
    const retry = { ...own, sparkRuleCardId: 'card-a' };
    const fromAsk = { ...own, origin: 'assistant' as const };
    expect(authorTag(own)).toBeNull();
    expect(authorTag(retry)).toBe('Retry');
    expect(authorTag(fromAsk)).toBe('Ask Spark');
    expect([own, retry, fromAsk].map(canEdit)).toEqual([true, false, true]);
  });

  it('says queued messages go to the agent while it only waits, when the user wrote one', () => {
    expect(queueMode(1, [{ status: 'running' }], false)).toBe('agent-waits');
    expect(queueMode(1, [{ status: 'running' }], true)).toBe('waiting');
    expect(queueMode(0, [{ status: 'running' }], false)).toBe('waiting');
    const own = item('a', 1);
    const fromAsk = { ...own, origin: 'assistant' as const };
    expect(stripNote('agent-waits', [fromAsk, own])).toBe('Sends to the agent while it waits');
    expect(stripNote('agent-waits', [fromAsk])).toBe('Sends when this turn ends');
    expect(stripNote('waiting', [own])).toBe('Sends when this turn ends');
  });

  it('says a message from the chat’s own thread reaches the agent before the turn ends, unless the user’s message is ahead', () => {
    const report = {
      ...item('r', 1),
      origin: 'chat' as const,
      threadNote: 'report' as const,
      reachesWaitingAgent: true,
    };
    const reply = { ...item('p', 1), origin: 'chat' as const, reachesWaitingAgent: true };
    const fromElsewhere = { ...item('e', 1), origin: 'chat' as const };
    const second = { ...report, id: 'r2', position: 2 };
    const wrapUp = { ...item('w', 2), origin: 'chat' as const, threadNote: 'wrap_up' as const };
    const command = { ...item('c', 1), content: '/context' };
    const soon = 'Reaches the agent as soon as it can take it, at the latest when this turn ends';
    expect(stripNote('agent-waits', [report])).toBe(soon);
    expect(stripNote('waiting', [report])).toBe(soon);
    expect(stripNote('waiting', [report, second])).toBe(
      'Reach the agent in order as soon as it can take them, at the latest when this turn ends',
    );
    expect(stripNote('agent-waits', [report, wrapUp])).toBe(
      'Your threads’ messages reach the agent as soon as it can take them; the rest when this turn ends',
    );
    expect(stripNote('waiting', [reply])).toBe(soon);
    expect(stripNote('waiting', [fromElsewhere])).toBe('Sends when this turn ends');
    expect(stripNote('agent-waits', [wrapUp])).toBe('Sends when this turn ends');
    expect(stripNote('agent-waits', [command, report], false, KNOWN)).toBe(
      'Send in order when this turn ends',
    );
    expect(stripNote('agent-waits', [report, item('a', 2)])).toBe(
      'Sends to the agent while it waits',
    );
    expect(stripNote('paused', [report])).toMatch(/^Paused because the last turn stopped/);
    expect(stripNote('next', [report])).toBe('Sending the next one…');
  });

  it('says the next message will ask for a change to the plan, only while a turn runs', () => {
    const own = item('a', 1);
    const second = item('b', 2);
    expect(stripNote('waiting', [own], true)).toBe(
      'Will ask for this change when the plan is ready',
    );
    expect(stripNote('agent-waits', [own, second], true)).toBe(
      'Will ask for the first change when the plan is ready',
    );
    expect(stripNote('paused', [own], true)).toMatch(/^Paused because the last turn stopped/);
    expect(stripNote('held', [own], true)).toMatch(/^Held while Spark is paused/);
  });
});

it('names a thread report, a wrap-up and a suggestion for what they are', () => {
  const from = { origin: 'chat' as const, fromChat: 'Orders API' };
  expect(authorTag({ ...from, threadNote: 'report' })).toBe('Thread report');
  expect(authorTag({ ...from, threadNote: 'suggestion' })).toBe('Thread suggestion');
  expect(authorTag({ origin: 'chat', fromChat: 'Spark', threadNote: 'wrap_up' })).toBe(
    'Threads wrap-up',
  );
  expect(authorTag(from)).toBe('From Orders API');
});
