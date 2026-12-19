import { describe, expect, it } from 'vitest';
import type { ConversationDetail, MemberMessage, Run } from '@spark-outpost/contracts';
import type { TurnRowPart } from '../rows/turn-rows.ts';
import { canResend, seenAfter, steerGroups, steerMarks, steerStatus } from './steer-model.ts';

const TOP = 'top';
const DELIVERED_AT = '2026-10-05T10:01:00.000Z';
const HANDED_AT = '2026-10-05T10:00:45.000Z';

const run = (status: Run['status']) =>
  ({ id: TOP, status, parentRunId: null, provider: 'claude' }) as Run;

const steer = (id: string, extra: Partial<MemberMessage> = {}): MemberMessage => ({
  id,
  runId: TOP,
  body: `body ${id}`,
  urgency: 'now',
  status: 'queued',
  messageId: null,
  createdAt: '2026-10-05T10:00:30.000Z',
  deliveredAt: null,
  ...extra,
});

const delivered = (id: string, extra: Partial<MemberMessage> = {}) =>
  steer(id, { status: 'delivered', deliveredAt: DELIVERED_AT, ...extra });

const detail = (status: Run['status']) =>
  ({ runs: [run(status)], messages: [], memberMessages: [] }) as unknown as ConversationDetail;

const NOT_SEEN = { taken: false, answered: false, shown: true };
const TAKEN = { taken: true, answered: false, shown: true };
const ANSWERED = { taken: true, answered: true, shown: true };

describe('a message sent to a running solo turn', () => {
  const live = detail('running');
  const running = run('running');

  it('promises no next step while the turn has shown nothing yet', () => {
    const nothing = { taken: false, answered: false, shown: false };
    expect(steerStatus(steer('a'), live, running, false, nothing).text).toBe(
      'Sending · Claude gets it once it starts responding',
    );
    expect(steerStatus(delivered('a'), live, running, false, nothing).text).toBe(
      'Sent · Claude reads it once it starts responding',
    );
    const steers: TurnRowPart = { kind: 'steers', key: 's', ids: ['a'], wroteAfter: false };
    const text: TurnRowPart = { kind: 'text', key: 't', text: 'On it.' };
    expect(seenAfter([steers], 0).shown).toBe(false);
    expect(seenAfter([steers], 0, true).shown).toBe(true);
    expect(seenAfter([text, steers], 1)).toEqual({ taken: false, answered: false, shown: true });
  });

  it('tells apart a message still with Spark, one handed over, and one the agent accepted', () => {
    const handed = steer('a', { handedAt: HANDED_AT });
    const texts = [steer('a'), handed, delivered('a')].map(
      (message) => steerStatus(message, live, running, false, NOT_SEEN).text,
    );

    expect(texts).toEqual([
      'Sending · Claude gets it at its next step',
      'Sent · waiting for Claude to pick it up',
      'Sent · Claude reads it at its next step',
    ]);
    expect(steerStatus(handed, live, running, false, NOT_SEEN).tone).toBe('wait');
  });

  it('says plainly when the agent has not answered the hand-over in time', () => {
    const unanswered = steer('a', { handedAt: HANDED_AT, delay: 'unanswered' });
    expect(steerStatus(unanswered, live, running, false, NOT_SEEN)).toEqual({
      text: "Sent · Claude hasn't picked it up yet",
      tone: 'wait',
    });
  });

  it('says plainly when the agent stayed busy past the limit, before and after it was sent', () => {
    expect(steerStatus(steer('a', { delay: 'held' }), live, running, false, NOT_SEEN).text).toBe(
      'Waiting · Claude is busy with background work',
    );
    const late = delivered('a', { delay: 'held' });
    expect(steerStatus(late, live, running, false, NOT_SEEN).text).toBe(
      'Sent · Claude reads it when its current work ends',
    );
    expect(steerStatus(late, live, running, false, TAKEN).text).toBe('Claude took this in');
  });

  it('says the agent is busy with background work while it holds the message, handed over or not', () => {
    const waiting = { text: 'Waiting · Claude is busy with background work', tone: 'wait' };
    const held = steer('a', { delay: 'held' });
    const heldAndHanded = steer('a', { delay: 'held', handedAt: HANDED_AT });

    expect(steerStatus(held, live, running, false, NOT_SEEN)).toEqual(waiting);
    expect(steerStatus(heldAndHanded, live, running, false, NOT_SEEN)).toEqual(waiting);
  });

  it('says a message no agent can take in this turn goes as the next message', () => {
    const next = steer('a', { delay: 'next_turn' });
    expect(steerStatus(next, live, running, false, NOT_SEEN)).toEqual({
      text: 'Goes as your next message when this turn ends',
      tone: 'wait',
    });
    const claimed = steer('a', { delay: 'next_turn', handedAt: HANDED_AT });
    expect(steerStatus(claimed, live, running, false, NOT_SEEN).text).toBe(
      'Sent · waiting for Claude to pick it up',
    );
    const ended = detail('succeeded');
    expect(steerStatus(next, ended, run('succeeded'), false, NOT_SEEN).text).toBe(
      'Sending this as your next message',
    );
  });

  it('keeps messages in different states on separate status lines', () => {
    const groups = steerGroups(
      [steer('a'), steer('b', { handedAt: HANDED_AT }), delivered('c')],
      live,
      running,
      false,
      NOT_SEEN,
    );
    expect(groups.map((group) => group.messages.map((message) => message.id))).toEqual([
      ['a'],
      ['b'],
      ['c'],
    ]);
  });

  it('says the agent took it in, with the time it arrived, once anything follows it', () => {
    expect(steerStatus(delivered('a'), live, running, false, TAKEN)).toEqual({
      text: 'Claude took this in',
      tone: 'ok',
      at: DELIVERED_AT,
    });
  });
});

describe('a message sent to a turn the user stopped', () => {
  const stopped = detail('cancelled');
  const cancelled = run('cancelled');

  it('says the turn stopped before the agent read it, and offers to send it again', () => {
    const missed = steer('a', { status: 'missed' });
    expect(steerStatus(missed, stopped, cancelled, false, NOT_SEEN)).toEqual({
      text: 'Stopped before Claude read this',
      tone: 'miss',
    });
    expect(canResend(missed)).toBe(true);
  });

  it('says delivery could not be confirmed, not that it went unread, when nobody can tell whether the agent got it', () => {
    const unknown = steer('a', { status: 'missed', delay: 'unanswered' });
    expect(steerStatus(unknown, stopped, cancelled, false, NOT_SEEN)).toEqual({
      text: "Spark couldn't confirm Claude got this",
      tone: 'miss',
    });
    expect(canResend(unknown)).toBe(true);
  });

  it('says the turn stopped before an answer when the agent took it in and wrote nothing after', () => {
    expect(steerStatus(delivered('a'), stopped, cancelled, false, TAKEN)).toEqual({
      text: 'Stopped before Claude answered this',
      tone: 'stopped',
    });
    expect(steerStatus(delivered('a'), stopped, cancelled, false, ANSWERED).text).toBe(
      'Claude took this in',
    );
  });

  it('never offers to resend a message that was taken in or already became a message', () => {
    expect(canResend(delivered('a'))).toBe(false);
    expect(canResend(steer('a', { status: 'missed', messageId: 'a' }))).toBe(false);
  });
});

describe('a finished turn', () => {
  it('keeps a message the agent took in as taken in, even with nothing after it', () => {
    const done = detail('succeeded');
    expect(steerStatus(delivered('a'), done, run('succeeded'), false, NOT_SEEN).text).toBe(
      'Claude took this in',
    );
  });
});

describe('steerGroups', () => {
  it('gives messages taken in together one status line', () => {
    const groups = steerGroups(
      [delivered('a'), delivered('b'), delivered('c')],
      detail('running'),
      run('running'),
      false,
      TAKEN,
    );
    expect(groups.map((group) => group.messages.map((message) => message.id))).toEqual([
      ['a', 'b', 'c'],
    ]);
  });

  it('keeps messages taken in moments apart together, with the latest time', () => {
    const later = '2026-10-05T10:01:20.000Z';
    const groups = steerGroups(
      [delivered('a'), delivered('b', { deliveredAt: later }), steer('c')],
      detail('running'),
      run('running'),
      false,
      TAKEN,
    );
    expect(groups.map((group) => group.messages.length)).toEqual([2, 1]);
    expect(groups[0]?.status.at).toBe(later);
  });
});

describe('steerMarks', () => {
  it('anchors a delivered message where the reply stood, and an unread one at the end', () => {
    const [anchored, unread] = steerMarks([
      delivered('a', { textOffset: 12, textBefore: 'Looking now.', textHeld: 0 }),
      steer('b'),
    ]);
    expect(anchored).toEqual({
      id: 'a',
      anchor: { textOffset: 12, textBefore: 'Looking now.', textHeld: 0 },
      time: Date.parse(DELIVERED_AT),
    });
    expect(unread?.anchor).toBeNull();
    expect(unread?.time).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('seenAfter', () => {
  const steers: TurnRowPart = { kind: 'steers', key: 's', ids: ['a'], wroteAfter: false };
  const rows: TurnRowPart = { kind: 'rows', key: 'r', rows: [] };
  const text: TurnRowPart = { kind: 'text', key: 't', text: 'On it.' };

  it('counts steps and text after the message, not other messages', () => {
    const nothing = { ...NOT_SEEN, shown: false };
    expect(seenAfter([steers], 0)).toEqual(nothing);
    expect(seenAfter([steers, { ...steers, key: 's2' }], 0)).toEqual(nothing);
    expect(seenAfter([steers, rows], 0)).toEqual(TAKEN);
    expect(seenAfter([steers, rows, text], 0)).toEqual(ANSWERED);
  });

  it('counts text the agent added to the paragraph the message sits after', () => {
    expect(seenAfter([text, { ...steers, wroteAfter: true }], 1)).toEqual(ANSWERED);
  });
});
