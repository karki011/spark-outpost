import {
  EventType,
  TURN_WATCH_ACTIVITY,
  turnWatchSchema,
  type RunEvent,
  type TurnWatch,
} from '@spark-outpost/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderOutput } from '../providers/provider.ts';
import { watchTurn, type TurnWatcher } from './turn-watch.ts';

const START = Date.parse('2026-12-18T10:00:00.000Z');
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const text: ProviderOutput = { kind: 'text_delta', delta: 'Working.' };
const parked = (agents: number, tasks: number, wakesAt?: number): ProviderOutput => ({
  kind: 'background_work',
  agents,
  tasks,
  names: [],
  ...(wakesAt === undefined ? {} : { wakesAt }),
});

interface Watched {
  watcher: TurnWatcher;
  records: TurnWatch[];
  lines: string[];
}

function watched(fail: boolean | (() => boolean) = false): Watched {
  const records: TurnWatch[] = [];
  const lines: string[] = [];
  const fails = typeof fail === 'function' ? fail : () => fail;
  const watcher = watchTurn({
    runId: 'run-1',
    tickMs: SECOND,
    log: (line) => lines.push(line),
    append: async (event: RunEvent) => {
      if (fails()) throw new Error('The lease is gone.');
      if (event.type !== EventType.ACTIVITY_SNAPSHOT) return null;
      if (event.activityType !== TURN_WATCH_ACTIVITY) return null;
      records.push(turnWatchSchema.parse(event.content));
      return null;
    },
  });
  return { watcher, records, lines };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the turn watchdog', () => {
  it('records nothing while the agent keeps sending events', async () => {
    const { watcher, records, lines } = watched();
    for (let second = 0; second < 180; second += 30) {
      await pass(30 * SECOND);
      watcher.observe(text);
    }
    await watcher.dispose();

    expect(records).toEqual([]);
    expect(lines).toEqual([]);
  });

  it('logs once and records a prompt in flight after a minute with no agent event', async () => {
    const { watcher, records, lines } = watched();
    await pass(59 * SECOND);
    expect(records).toEqual([]);

    await pass(4 * MINUTE);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Run run-1 has had no agent event since 2026-12-18T10:00:00.000Z');
    expect(lines[0]).toContain('It keeps running.');
    expect(records).toEqual([
      {
        state: 'prompt',
        since: '2026-12-18T10:00:00.000Z',
        lastEventAt: '2026-12-18T10:00:00.000Z',
        quiet: true,
      },
    ]);
    await watcher.dispose();
  });

  it('records that the agent is back when an event follows a quiet stretch, and can flag again', async () => {
    const { watcher, records, lines } = watched();
    await pass(2 * MINUTE);
    watcher.observe(text);
    await pass(SECOND);

    expect(records.map((record) => record.quiet)).toEqual([true, false]);
    expect(records[1]?.lastEventAt).toBe('2026-12-18T10:02:00.000Z');

    await pass(2 * MINUTE);
    expect(records.map((record) => record.quiet)).toEqual([true, false, true]);
    expect(lines).toHaveLength(2);
    await watcher.dispose();
  });

  it('records a parked turn with its counts and when it parked, again every five minutes', async () => {
    const { watcher, records } = watched();
    await pass(10 * SECOND);
    watcher.observe(parked(1, 2));
    await pass(11 * MINUTE);

    expect(records.map((record) => record.state)).toEqual(['parked', 'parked', 'parked']);
    expect(records[0]).toEqual({
      state: 'parked',
      since: '2026-12-18T10:00:10.000Z',
      lastEventAt: '2026-12-18T10:00:00.000Z',
      quiet: true,
      agents: 1,
      tasks: 2,
    });
    expect(records[2]?.since).toBe('2026-12-18T10:00:10.000Z');
    await watcher.dispose();
  });

  it('keeps when the turn parked while its counts change, and forgets it once nothing is left', async () => {
    const { watcher, records } = watched();
    watcher.observe(parked(2, 0));
    await pass(30 * SECOND);
    watcher.observe(parked(1, 0, START + 10 * MINUTE));
    await pass(MINUTE);

    expect(records[0]).toMatchObject({
      state: 'parked',
      since: '2026-12-18T10:00:00.000Z',
      agents: 1,
      wakesAt: START + 10 * MINUTE,
    });

    watcher.observe(parked(0, 0));
    await pass(6 * MINUTE);
    expect(records.at(-1)).toMatchObject({ state: 'prompt', quiet: true });
    await watcher.dispose();
  });

  it('says a steering request is unanswered, with how many messages wait on it', async () => {
    const { watcher, records, lines } = watched();
    watcher.observe(parked(0, 1));
    await pass(20 * SECOND);
    watcher.steersUnanswered(2);
    await pass(MINUTE);

    expect(records[0]).toMatchObject({
      state: 'steer',
      since: '2026-12-18T10:00:20.000Z',
      steers: 2,
      tasks: 1,
    });
    expect(lines[0]).toContain('Waiting for the agent to pick up 2 messages');

    watcher.steersUnanswered(0);
    await pass(5 * MINUTE);
    expect(records.at(-1)).toMatchObject({ state: 'parked' });
    await watcher.dispose();
  });

  it('clears a quiet record when the turn ends and writes nothing afterwards', async () => {
    const { watcher, records } = watched();
    await pass(2 * MINUTE);
    await watcher.dispose();
    await watcher.dispose();
    await pass(10 * MINUTE);

    expect(records.map((record) => record.quiet)).toEqual([true, false]);
  });

  it('clears Quiet on a later event when the first clear could not be written', async () => {
    let failing = false;
    const { watcher, records } = watched(() => failing);
    await pass(2 * MINUTE);
    failing = true;
    watcher.observe(text);
    await pass(SECOND);
    expect(records.map((record) => record.quiet)).toEqual([true]);

    failing = false;
    watcher.observe(text);
    await pass(0);

    expect(records.map((record) => record.quiet)).toEqual([true, false]);
    watcher.observe(text);
    await pass(10 * SECOND);
    expect(records).toHaveLength(2);
    await watcher.dispose();
  });

  it('clears Quiet on a later tick, and once more as the turn ends, when the clear keeps failing', async () => {
    let failuresLeft = 0;
    const { watcher, records } = watched(() => failuresLeft-- > 0);
    await pass(2 * MINUTE);
    failuresLeft = 3;
    watcher.observe(text);
    await pass(4 * SECOND);
    expect(records.map((record) => record.quiet)).toEqual([true, false]);

    await pass(2 * MINUTE);
    failuresLeft = 1;
    await watcher.dispose();

    expect(records.map((record) => record.quiet)).toEqual([true, false, true, false]);
  });

  it('writes its records as best-effort writes', async () => {
    const options: unknown[] = [];
    const watcher = watchTurn({
      runId: 'run-1',
      tickMs: SECOND,
      log: () => undefined,
      append: async (_event, given) => {
        options.push(given);
        return null;
      },
    });
    await pass(2 * MINUTE);
    await watcher.dispose();

    expect(options).toEqual([{ bestEffort: true }, { bestEffort: true }]);
  });

  it('never throws when a record cannot be written', async () => {
    const { watcher, lines } = watched(true);
    await pass(2 * MINUTE);
    watcher.observe(text);

    await expect(watcher.dispose()).resolves.toBeUndefined();
    expect(lines).toHaveLength(1);
  });
});
