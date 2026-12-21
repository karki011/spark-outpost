import {
  EventType,
  TOOL_REPEAT_ACTIVITY,
  toolRepeatSchema,
  toolRepeatText,
  type RunEvent,
  type ToolRepeat,
} from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../providers/provider.ts';
import { watchRepeats, type SteerNote } from './repeat-watch.ts';

const test: ProviderOutput = {
  kind: 'step_finished',
  name: 'Run `pnpm test --token=s3cret`',
  tool: true,
  toolKind: 'execute',
  target: 'pnpm test --token=s3cret',
  failed: true,
};
const edit: ProviderOutput = {
  kind: 'step_finished',
  name: 'Edit a.ts',
  tool: true,
  toolKind: 'edit',
  diffs: [{ path: 'a.ts', oldText: 'a', newText: 'b' }],
};
const read = (path: string): ProviderOutput => ({
  kind: 'step_finished',
  name: `Read ${path}`,
  tool: true,
  toolKind: 'read',
  target: path,
  path,
});
const poll: ProviderOutput = {
  kind: 'step_finished',
  name: 'TaskOutput',
  tool: true,
  toolKind: 'other',
  target: '{"task_id":"task-1"}',
  waits: true,
};
const fromSubagent = (output: ProviderOutput): ProviderOutput =>
  ({
    ...output,
    subagent: 'task-1',
  }) as ProviderOutput;

function watched(steer: SteerNote | null = async () => true) {
  const records: ToolRepeat[] = [];
  const notes: string[] = [];
  const lines: string[] = [];
  const watcher = watchRepeats({
    runId: 'run-1',
    secretValues: ['s3cret'],
    log: (line) => lines.push(line),
    steer: steer
      ? (text) => {
          notes.push(text);
          return steer(text);
        }
      : undefined,
    append: async (event: RunEvent) => {
      if (event.type !== EventType.ACTIVITY_SNAPSHOT) return null;
      if (event.activityType !== TOOL_REPEAT_ACTIVITY) return null;
      records.push(toolRepeatSchema.parse(event.content));
      return null;
    },
  });
  const finish = () => watcher.finish();
  const see = (...outputs: ProviderOutput[]) => {
    for (const output of outputs) watcher.observe(output);
    return watcher.settled();
  };
  return { see, finish, records, notes, lines };
}

describe('repeat watch', () => {
  it('sends one note on the first repeat, then shows the repeating state', async () => {
    const { see, records, notes } = watched();
    await see(test, test, test);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('repeated the same command 3 times');
    expect(notes[0]).not.toContain('s3cret');
    expect(records).toEqual([]);
    await see(test);
    expect(notes).toHaveLength(1);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ repeating: true, what: 'same command', count: 4 });
    expect(records[0]!.call).not.toContain('s3cret');
    expect(toolRepeatText(records[0]!)).toBe('Repeating · same command 4 times');
    await see(test);
    expect(toolRepeatText(records.at(-1)!)).toBe('Repeating · same command 5 times');
  });

  it('clears the repeating state after a call that changed a file', async () => {
    const { see, records, notes } = watched();
    await see(test, test, test, test, edit);
    expect(records.at(-1)).toEqual({ repeating: false });
    await see(test, test, test);
    expect(notes).toHaveLength(2);
  });

  it('clears the repeating state once the agent makes a different call', async () => {
    const { see, records } = watched();
    await see(test, test, test, test, read('b.ts'));
    expect(records.at(-1)).toEqual({ repeating: false });
    await see(read('c.ts'));
    expect(records).toHaveLength(2);
  });

  it('clears a shown repeat when the turn finishes', async () => {
    const { see, finish, records } = watched();
    await see(test, test, test, test);
    await finish();
    expect(records.at(-1)).toEqual({ repeating: false });
    await finish();
    expect(records).toHaveLength(2);
  });

  it('records nothing at the end when nothing was shown', async () => {
    const { see, finish, records } = watched();
    await see(test, test, test);
    await finish();
    expect(records).toEqual([]);
  });

  it('never flags waits on sub-agents or background work', async () => {
    const { see, notes, records } = watched();
    await see(poll, poll, poll, poll, poll);
    expect(notes).toEqual([]);
    expect(records).toEqual([]);
  });

  it('does not clear for progress when nothing was shown', async () => {
    const { see, records } = watched();
    await see(test, test, test, edit);
    expect(records).toEqual([]);
  });

  it('watches a sub-agent apart from the lead', async () => {
    const { see, notes } = watched();
    await see(test, fromSubagent(test), test, fromSubagent(test));
    expect(notes).toEqual([]);
    await see(fromSubagent(test));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('A sub-agent has');
  });

  it('logs when the note did not reach the agent and never stops anything', async () => {
    const { see, lines, records } = watched(async () => false);
    await see(test, test, test);
    await Promise.resolve();
    expect(lines.some((line) => line.includes('did not reach the agent'))).toBe(true);
    await see(test);
    expect(records.at(-1)).toMatchObject({ repeating: true, count: 4 });
  });

  it('still shows the state when the turn cannot be steered', async () => {
    const { see, records, notes } = watched(null);
    await see(test, test, test, test);
    expect(notes).toEqual([]);
    expect(records).toEqual([
      { repeating: true, what: 'same command', count: 4, call: expect.any(String) },
    ]);
  });
});
