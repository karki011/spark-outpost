import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  newMessage,
  outcomeUnknown,
  step,
  type FateEvent,
  type MessageFate,
} from './message-fate.ts';

const RUNS = { seed: 20261218, numRuns: 4000 };

const plain = (
  type: Exclude<FateEvent['type'], 'answered' | 'delivery_written' | 'spark_interrupt'>,
) => fc.constant<FateEvent>({ type });

const handOverEvents = [
  plain('claimed'),
  fc
    .constantFrom<boolean | 'later' | 'overdue'>(true, false, 'later', 'overdue')
    .map((outcome): FateEvent => ({ type: 'answered', outcome })),
  plain('stored'),
  plain('prompt_sent'),
  fc.boolean().map((ok): FateEvent => ({ type: 'delivery_written', ok })),
  plain('step_observed'),
  plain('deferred'),
];

const doubtEvents = [plain('no_answer_in_time'), plain('prompt_failed')];

const endEvents = [
  plain('user_stop'),
  fc.boolean().map((forThis): FateEvent => ({ type: 'spark_interrupt', forThis })),
  plain('run_end'),
  plain('lease_lost'),
  plain('crash_recovery'),
  plain('recovery_cut_short'),
  plain('leftover_dispatch'),
  plain('ask_pass'),
  plain('user_resend'),
];

const anyEvent = fc.oneof(...handOverEvents, ...doubtEvents, ...endEvents);
const sequences = fc.array(anyEvent, { maxLength: 40, size: 'max' });
const messages = fc
  .tuple(
    fc.constantFrom<'now' | 'next'>('now', 'next'),
    fc.constantFrom<'user' | 'ask'>('user', 'ask'),
  )
  .map(([urgency, kind]) => newMessage(urgency, kind));

const DRAIN: FateEvent[] = [
  { type: 'run_end' },
  { type: 'lease_lost' },
  { type: 'crash_recovery' },
  { type: 'leftover_dispatch' },
  { type: 'ask_pass' },
];

interface Step {
  before: MessageFate;
  event: FateEvent;
  after: MessageFate;
}

function everyStep(start: MessageFate, events: readonly FateEvent[], check: (step: Step) => void) {
  let before = start;
  for (const event of events) {
    const after = step(before, event);
    check({ before, event, after });
    before = after;
  }
  return before;
}

const sameRow = (before: MessageFate, after: MessageFate) =>
  expect({ ...after, clock: 0 }).toEqual({ ...before, clock: 0 });

describe('the fate of a message sent during a turn, over random orders of events', () => {
  it('is delivered only with evidence the agent accepted it', async () => {
    await fc.assert(
      fc.property(messages, sequences, (message, events) => {
        const recovered = !events.some((event) => event.type === 'recovery_cut_short');
        everyStep(message, events, ({ after }) => {
          if (after.status !== 'delivered') return;
          expect(after.acceptedAt).not.toBeNull();
          if (recovered && after.runEnded && after.promptFailed) expect(after.read).toBe(true);
        });
      }),
      RUNS,
    );
  });

  it('is never sent on its own after the user pressed Stop', async () => {
    await fc.assert(
      fc.property(messages, sequences, (message, events) => {
        const end = everyStep(message, [...events, ...DRAIN], ({ before, after }) => {
          if (before.stop !== 'user') return;
          expect(after.sentOnItsOwn).toBe(before.sentOnItsOwn);
          expect(after.delay).not.toBe('next_turn');
          if (!before.handed) expect(after.handed).toBe(false);
        });
        if (end.stop === 'user') expect(['delivered', 'missed', 'sent']).toContain(end.status);
        if (end.stop === 'user' && end.status === 'sent') {
          expect(end.sentOnItsOwn + end.resent).toBe(1);
        }
      }),
      RUNS,
    );
  });

  it('goes as the next message exactly once when a turn that was not stopped ends without it', async () => {
    const calm = fc.array(
      fc.oneof(...handOverEvents, plain('run_end'), plain('leftover_dispatch')),
      {
        maxLength: 40,
        size: 'max',
      },
    );
    await fc.assert(
      fc.property(calm, (events) => {
        const end = everyStep(newMessage('now'), [...events, ...DRAIN], ({ after }) => {
          expect(after.sentOnItsOwn).toBeLessThanOrEqual(1);
          expect(after.status).not.toBe('missed');
        });
        expect(['delivered', 'sent']).toContain(end.status);
        expect(end.sentOnItsOwn).toBe(end.status === 'sent' ? 1 : 0);
      }),
      RUNS,
    );
  });

  it('is never sent on its own more than once, and never left waiting once everything has run', async () => {
    await fc.assert(
      fc.property(messages, sequences, (message, events) => {
        const end = everyStep(message, [...events, ...DRAIN], ({ after }) => {
          expect(after.sentOnItsOwn).toBeLessThanOrEqual(1);
        });
        expect(['delivered', 'missed', 'sent']).toContain(end.status);
      }),
      RUNS,
    );
  });

  it('ends missed with the unknown mark, and is never sent again on its own, when nobody can tell whether the agent got it', async () => {
    await fc.assert(
      fc.property(messages, sequences, (message, events) => {
        everyStep(message, [...events, ...DRAIN], ({ before, event, after }) => {
          const settling = event.type === 'run_end' || event.type === 'crash_recovery';
          const becameMissed = before.status !== 'missed' && after.status === 'missed';
          const inDoubt = event.type === 'crash_recovery' || outcomeUnknown(before);
          if (settling && becameMissed && inDoubt) expect(after.delay).toBe('unanswered');
          if (before.status === 'queued' && before.handed) {
            expect(after.sentOnItsOwn).toBe(before.sentOnItsOwn);
          }
          if (before.status !== 'missed') return;
          expect(after.sentOnItsOwn).toBe(before.sentOnItsOwn);
          if (before.delay === 'unanswered') expect(after.askRequeued).toBe(before.askRequeued);
        });
      }),
      RUNS,
    );
  });

  it('is not treated as stopped by the user when Spark itself interrupted the turn', async () => {
    const noUserStop = fc.array(
      fc.oneof(...handOverEvents, ...endEvents.slice(1, 3), plain('leftover_dispatch')),
      { maxLength: 40, size: 'max' },
    );
    await fc.assert(
      fc.property(noUserStop, (events) => {
        const interrupted = step(newMessage('now'), { type: 'spark_interrupt', forThis: true });
        expect(interrupted).toMatchObject({ status: 'interrupting', stop: 'spark' });
        const end = everyStep(interrupted, [...events, ...DRAIN], ({ after }) => {
          expect(['interrupting', 'sent']).toContain(after.status);
        });
        expect(end).toMatchObject({ status: 'sent', sentOnItsOwn: 1 });
        const beside = step(newMessage('now'), { type: 'spark_interrupt', forThis: false });
        const other = everyStep(beside, [...events, ...DRAIN], () => undefined);
        if (other.acceptedAt === null) expect(other).toMatchObject({ status: 'sent' });
      }),
      RUNS,
    );
  });

  it('is neither claimed nor settled by a worker that lost its lease, which may only record an acceptance its agent gave', async () => {
    await fc.assert(
      fc.property(messages, sequences, (message, events) => {
        everyStep(message, events, ({ before, event, after }) => {
          if (before.lease) return;
          if (event.type === 'claimed') sameRow(before, after);
          if (event.type !== 'run_end') return;
          const recorded = after.status === 'delivered' && before.status !== 'delivered';
          if (recorded) expect(before.acceptedAt).not.toBeNull();
          else sameRow(before, after);
        });
      }),
      RUNS,
    );
  });

  it('never leaves sent, leaves missed only when the user sends it again, and leaves delivered only as missed before its turn is settled', async () => {
    await fc.assert(
      fc.property(messages, sequences, (message, events) => {
        everyStep(message, events, ({ before, event, after }) => {
          if (before.status === 'sent') expect(after.status).toBe('sent');
          if (before.status === 'missed' && event.type !== 'user_resend') {
            expect(after.status).toBe('missed');
          }
          if (before.status !== 'delivered') return;
          expect(['delivered', 'missed']).toContain(after.status);
          if (before.runEnded) expect(after.status).toBe('delivered');
        });
      }),
      RUNS,
    );
  });
});
