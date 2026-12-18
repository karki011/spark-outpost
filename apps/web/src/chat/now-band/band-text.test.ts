import { describe, expect, it } from 'vitest';
import type { LiveReport } from '../status/status-store.ts';
import type { BandRow } from './band-model.ts';
import { NO_RESPONSE, quietNote, quietSince, settledRows, workDoing } from './band-text.ts';

const claude: LiveReport = {
  id: 'r',
  name: 'Claude',
  provider: 'claude',
  kind: 'agent',
  working: true,
  step: null,
  since: 0,
  outputAt: 1_000,
};

describe('what the turn row says it is doing', () => {
  it('says the agent waits on its sub-agents instead of naming a step', () => {
    expect(workDoing({ ...claude, doing: 'waiting on 2 sub-agents' })).toBe(
      'waiting on 2 sub-agents',
    );
  });

  it('says thinking when the agent reports nothing else', () => {
    expect(workDoing(claude)).toBe('thinking');
    expect(workDoing({ ...claude, step: 'Thinking' })).toBe('thinking');
  });

  it('names the step and the current to-do item', () => {
    expect(workDoing({ ...claude, step: 'Edit `table.tsx`' })).toBe('Editing table.tsx');
    expect(workDoing({ ...claude, todo: 'Update the divider test' })).toBe(
      'thinking · Update the divider test',
    );
  });

  it('names a crew member at work, and the lead choosing the next step', () => {
    expect(workDoing({ ...claude, name: 'Bolt', kind: 'crew', step: 'Read `CLAUDE.md`' })).toBe(
      'Bolt · Reading CLAUDE.md',
    );
    expect(workDoing({ ...claude, name: 'Jev', kind: 'lead' })).toBe(
      'Jev · choosing the next step',
    );
  });

  it('names a command whose text has not arrived yet', () => {
    expect(workDoing({ ...claude, step: 'Terminal' })).toBe('Running a command');
  });
});

describe('when the turn row says the agent is quiet', () => {
  it('counts quiet time only while thinking or starting', () => {
    expect(quietSince(claude)).toBe(1_000);
    expect(quietSince({ ...claude, doing: 'starting' })).toBe(1_000);
    expect(quietSince({ ...claude, step: 'Thinking' })).toBe(1_000);
    expect(quietSince({ ...claude, step: '`pnpm test`' })).toBeNull();
    expect(quietSince({ ...claude, doing: 'sleeping until 14:05' })).toBeNull();
    expect(quietSince(null)).toBeNull();
  });

  it('stops calling a turn starting after a minute with nothing from the agent', () => {
    const row: BandRow = {
      kind: 'turn',
      id: 'turn:a',
      label: 'Turn',
      detail: 'starting',
      since: 1_000,
      quietSince: null,
      stop: null,
    };
    expect(settledRows([row], 60_000)).toEqual([row]);
    expect(settledRows([row], 61_000)).toEqual([{ ...row, detail: NO_RESPONSE }]);
    const reading = { ...row, detail: 'Reading a.ts' };
    expect(settledRows([reading], 10 * 60_000)).toEqual([reading]);
    const spark: BandRow = { ...row, kind: 'spark' };
    expect(settledRows([spark], 10 * 60_000)).toEqual([spark]);
  });

  it('says so only after a minute without output', () => {
    expect(quietNote(1_000, 59_000)).toBeNull();
    expect(quietNote(1_000, 3 * 60_000 + 1_000)).toBe('No output for 3m');
    expect(quietNote(null, 10 * 60_000)).toBeNull();
  });
});
