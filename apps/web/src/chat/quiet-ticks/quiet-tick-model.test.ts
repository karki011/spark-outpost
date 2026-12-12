import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuietTick } from '@spark-outpost/contracts';
import type { HourCycle } from '../../calendar/clock-format.ts';
import { foldQuietTicks, quietTicksLine, tickTime } from './quiet-tick-model.ts';

const mac = vi.hoisted(() => ({ cycle: 'h23' as HourCycle }));
vi.mock('../../desktop/hour-cycle.ts', () => ({ hourCycle: () => mac.cycle }));

afterEach(() => {
  mac.cycle = 'h23';
});

const WATCH: QuietTick = { workflowId: 'watch-reviews', workflowName: 'Watch reviews' };
const DISK: QuietTick = { workflowId: 'disk', workflowName: 'Disk check' };

interface TestTurn {
  run: { id: string; quietTick?: QuietTick; createdAt: string; finishedAt: string | null };
}

const turn = (id: string, quietTick?: QuietTick): TestTurn => ({
  run: {
    id,
    createdAt: '2026-12-11T10:00:00.000Z',
    finishedAt: null,
    ...(quietTick ? { quietTick } : {}),
  },
});

const singles = (turns: TestTurn[]) => turns.map((one) => [one]);

const shape = (turns: TestTurn[], blocks?: TestTurn[][]) =>
  foldQuietTicks(blocks ?? singles(turns)).map((block) => ({
    kind: block.kind,
    ids: block.turns.map((one) => one.run.id),
    ...(block.kind === 'quiet' ? { workflow: block.tick.workflowId } : {}),
  }));

describe('folding quiet clean ticks', () => {
  it('folds consecutive quiet clean ticks of one workflow into one block', () => {
    expect(
      shape([turn('a'), turn('t1', WATCH), turn('t2', WATCH), turn('t3', WATCH), turn('b')]),
    ).toEqual([
      { kind: 'turns', ids: ['a'] },
      { kind: 'quiet', ids: ['t1', 't2', 't3'], workflow: 'watch-reviews' },
      { kind: 'turns', ids: ['b'] },
    ]);
  });

  it('leaves a single quiet tick as an ordinary turn', () => {
    expect(shape([turn('a'), turn('t1', WATCH), turn('b')])).toEqual([
      { kind: 'turns', ids: ['a'] },
      { kind: 'turns', ids: ['t1'] },
      { kind: 'turns', ids: ['b'] },
    ]);
  });

  it('breaks the group at any other turn: a finding, a failure, a running tick or a message', () => {
    expect(
      shape([
        turn('t1', WATCH),
        turn('t2', WATCH),
        turn('found'),
        turn('t3', WATCH),
        turn('t4', WATCH),
      ]),
    ).toEqual([
      { kind: 'quiet', ids: ['t1', 't2'], workflow: 'watch-reviews' },
      { kind: 'turns', ids: ['found'] },
      { kind: 'quiet', ids: ['t3', 't4'], workflow: 'watch-reviews' },
    ]);
  });

  it('starts a new group when the workflow changes', () => {
    expect(
      shape([
        turn('w1', WATCH),
        turn('w2', WATCH),
        turn('d1', DISK),
        turn('d2', DISK),
        turn('w3', WATCH),
      ]),
    ).toEqual([
      { kind: 'quiet', ids: ['w1', 'w2'], workflow: 'watch-reviews' },
      { kind: 'quiet', ids: ['d1', 'd2'], workflow: 'disk' },
      { kind: 'turns', ids: ['w3'] },
    ]);
  });

  it('keeps a block of several turns, such as follow-up rounds, whole and unfolded', () => {
    const rounds = [turn('r1', WATCH), turn('r2', WATCH)];
    expect(shape([], [[turn('t1', WATCH)], rounds, [turn('t2', WATCH)]])).toEqual([
      { kind: 'turns', ids: ['t1'] },
      { kind: 'turns', ids: ['r1', 'r2'] },
      { kind: 'turns', ids: ['t2'] },
    ]);
  });

  it('keeps the first tick at the head while new ticks are added, so the group keeps its key', () => {
    const before = shape([turn('t1', WATCH), turn('t2', WATCH)]);
    const after = shape([turn('t1', WATCH), turn('t2', WATCH), turn('t3', WATCH)]);
    expect(before[0]?.ids[0]).toBe('t1');
    expect(after[0]?.ids).toEqual(['t1', 't2', 't3']);
  });

  it('returns nothing for no turns', () => {
    expect(foldQuietTicks([])).toEqual([]);
  });
});

describe('the folded line', () => {
  const at = new Date(2026, 11, 11, 14, 30).getTime();

  it('names the workflow, the count and the last time in the Mac’s 24-hour setting', () => {
    expect(quietTicksLine('Watch reviews', 12, at)).toBe(
      'Watch reviews checked 12 times, found nothing · last at 14:30',
    );
  });

  it('follows the Mac’s 12-hour setting', () => {
    mac.cycle = 'h12';
    expect(quietTicksLine('Watch reviews', 3, at)).toBe(
      'Watch reviews checked 3 times, found nothing · last at 2:30 PM',
    );
  });

  it('times a tick by when it finished, else when it was created', () => {
    expect(tickTime({ createdAt: '2026-12-11T10:00:00.000Z', finishedAt: null })).toBe(
      Date.parse('2026-12-11T10:00:00.000Z'),
    );
    expect(
      tickTime({ createdAt: '2026-12-11T10:00:00.000Z', finishedAt: '2026-12-11T10:01:00.000Z' }),
    ).toBe(Date.parse('2026-12-11T10:01:00.000Z'));
  });
});
