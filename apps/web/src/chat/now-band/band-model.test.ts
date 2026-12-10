import { describe, expect, it } from 'vitest';
import {
  announcement,
  bandRows,
  collapsedStop,
  headlineText,
  outOfThread,
  stopKey,
  type BandInput,
} from './band-model.ts';

const EMPTY: BandInput = { turn: null, rounds: [], sparks: [], workflows: [], tasks: [] };

const turn = { runId: 'turn-1', doing: 'Running pnpm test', since: 1000, quietSince: null };
const round = {
  runId: 'round-1',
  title: 'PR #7 · round 2',
  doing: 'Editing calc.py',
  since: 2000,
  quietSince: null,
};
const spark = {
  runId: 'spark-1',
  owner: 'turn-1',
  name: 'Triage',
  doing: 'reading ci/failures.log',
};
const workflow = {
  turnRunId: 'turn-1',
  workflowRunId: 'wf-1',
  name: 'The Gauntlet',
  step: 'step 1 of 7 · Triage',
};
const task = {
  runId: 'turn-1',
  owner: 'turn-1',
  taskId: 'task-1',
  title: 'pnpm test:changed',
  canStop: true,
  since: 500,
};

function stops(input: BandInput) {
  return bandRows(input).map((row) => row.stop?.label ?? null);
}

describe('band rows', () => {
  it('shows nothing when nothing runs', () => {
    expect(bandRows(EMPTY)).toEqual([]);
    expect(headlineText([])).toBe('');
    expect(collapsedStop([])).toBeNull();
    expect(announcement([])).toBe('');
  });

  it('a turn alone is one row stopped by Esc', () => {
    const rows = bandRows({ ...EMPTY, turn });
    expect(rows.map((row) => [row.label, row.detail])).toEqual([['Turn', 'Running pnpm test']]);
    expect(collapsedStop(rows)).toMatchObject({ label: 'Stop turn', esc: true });
    expect(headlineText(rows)).toBe('Turn · Running pnpm test');
    expect(announcement(rows)).toBe('Turn · Running pnpm test');
  });

  it('a turn waiting on a card says so with the card, never starting', () => {
    const waiting = {
      ...turn,
      doing: null,
      quietSince: 500,
      waitingOn: { title: 'Run pnpm test?' },
    };
    const rows = bandRows({ ...EMPTY, turn: waiting });
    expect(headlineText(rows)).toBe('Waiting for you · Run pnpm test?');
    expect(rows[0]!.quietSince).toBeNull();
    expect(collapsedStop(rows)).toMatchObject({ label: 'Stop turn', esc: true });
    const untitled = bandRows({ ...EMPTY, turn: { ...waiting, waitingOn: { title: null } } });
    expect(headlineText(untitled)).toBe('Waiting for you');
  });

  it('says starting only before the turn has any step', () => {
    const quiet = { ...turn, doing: null };
    expect(headlineText(bandRows({ ...EMPTY, turn: quiet }))).toBe('Turn · starting');
    expect(headlineText(bandRows({ ...EMPTY, turn: { ...quiet, stepped: true } }))).toBe('Turn');
    expect(headlineText(bandRows({ ...EMPTY, turn: { ...turn, stepped: true } }))).toBe(
      'Turn · Running pnpm test',
    );
  });

  it('says aloud that nothing has come out for a while only when asked', () => {
    const rows = bandRows({ ...EMPTY, turn });
    expect(announcement(rows, true)).toBe('Turn · Running pnpm test. No output for over a minute.');
  });

  it('a PR round with no turn shows with its own stop and no Esc', () => {
    const rows = bandRows({ ...EMPTY, rounds: [round] });
    expect(stops({ ...EMPTY, rounds: [round] })).toEqual(['Stop round']);
    expect(collapsedStop(rows)).toEqual({
      label: 'Stop round',
      esc: false,
      target: { kind: 'run', runId: 'round-1' },
    });
    expect(headlineText(rows)).toBe('PR #7 · round 2 · Editing calc.py');
  });

  it('a workflow-lane run with its Spark step offers both stops but no collapsed stop', () => {
    const input = { ...EMPTY, sparks: [spark], workflows: [workflow] };
    const rows = bandRows(input);
    expect(stops(input)).toEqual(['Stop Triage', 'Stop workflow']);
    expect(collapsedStop(rows)).toBeNull();
    expect(headlineText(rows)).toBe('Triage · reading ci/failures.log · The Gauntlet');
    expect(announcement(rows)).toBe('2 running. Triage · reading ci/failures.log · The Gauntlet');
  });

  it("names a workflow beside a Spark only when the Spark is that workflow's", () => {
    const other = { ...workflow, turnRunId: 'lane-2', workflowRunId: 'wf-2' };
    const rows = bandRows({ ...EMPTY, sparks: [spark], workflows: [other] });
    expect(headlineText(rows)).toBe('Triage · reading ci/failures.log');
  });

  it('a workflow lane alone is stopped as a workflow', () => {
    const rows = bandRows({ ...EMPTY, workflows: [workflow] });
    expect(collapsedStop(rows)).toMatchObject({
      label: 'Stop workflow',
      target: { kind: 'workflow', workflowRunId: 'wf-1' },
    });
  });

  it('everything at once lists the turn first and the collapsed stop stays on the turn', () => {
    const input = { turn, rounds: [round], sparks: [spark], workflows: [workflow], tasks: [task] };
    const rows = bandRows(input);
    expect(rows.map((row) => row.kind)).toEqual(['turn', 'round', 'spark', 'workflow', 'task']);
    expect(stops(input)).toEqual([
      'Stop turn',
      'Stop round',
      'Stop Triage',
      'Stop workflow',
      'Stop',
    ]);
    expect(rows.filter((row) => row.stop?.esc)).toHaveLength(1);
    expect(collapsedStop(rows)?.label).toBe('Stop turn');
    expect(headlineText(rows)).toBe('Triage · reading ci/failures.log · The Gauntlet');
  });

  it('a turn and a PR round at once name the round in the headline', () => {
    const rows = bandRows({ ...EMPTY, turn, rounds: [round] });
    expect(headlineText(rows)).toBe('PR #7 · round 2 · Editing calc.py');
    expect(collapsedStop(rows)?.label).toBe('Stop turn');
  });

  it('a background task that cannot be stopped has no stop', () => {
    const rows = bandRows({ ...EMPTY, tasks: [{ ...task, canStop: false }] });
    expect(rows[0]!.stop).toBeNull();
    expect(collapsedStop(rows)).toBeNull();
    expect(headlineText(rows)).toBe('pnpm test:changed');
  });

  it('every row has a distinct id and stop key', () => {
    const rows = bandRows({
      turn,
      rounds: [round],
      sparks: [spark],
      workflows: [workflow],
      tasks: [task],
    });
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    const keys = rows.flatMap((row) => (row.stop ? [stopKey(row.stop.target)] : []));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('rows already shown in the thread', () => {
  const everything = {
    turn,
    rounds: [round],
    sparks: [spark],
    workflows: [workflow],
    tasks: [task],
  };

  it('leaves out the turn, its Sparks and its tasks while its working line is in view', () => {
    const rows = bandRows(outOfThread(everything, ['turn-1']));
    expect(rows.map((row) => row.kind)).toEqual(['round', 'workflow']);
    expect(collapsedStop(rows)).toBeNull();
  });

  it('leaves out a round whose card is in view', () => {
    const rows = bandRows(outOfThread({ ...EMPTY, rounds: [round] }, ['round-1']));
    expect(rows).toEqual([]);
  });

  it('keeps a workflow, whose stop the thread does not show', () => {
    const rows = bandRows(outOfThread({ ...EMPTY, workflows: [workflow] }, ['turn-1']));
    expect(stops({ ...EMPTY, workflows: [workflow] })).toEqual(['Stop workflow']);
    expect(rows.map((row) => row.kind)).toEqual(['workflow']);
  });

  it('shows everything once nothing is in view', () => {
    expect(bandRows(outOfThread(everything, []))).toEqual(bandRows(everything));
  });
});
