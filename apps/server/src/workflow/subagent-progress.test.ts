import {
  BACKGROUND_TASK,
  EventType,
  SUBAGENTS_ACTIVITY,
  SUBAGENT_REPORT,
  type RunEvent,
} from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../providers/provider.ts';
import { createSubagentProgress } from './subagent-progress.ts';

const started = (id: string, parentId: string | null = null): ProviderOutput => ({
  kind: 'subagent_started',
  id,
  parentId,
  name: `name ${id}`,
  task: 'task with sk-secret',
});

function waits(events: readonly RunEvent[]): number[] {
  return events.flatMap((event) =>
    event.type === EventType.ACTIVITY_SNAPSHOT && event.activityType === SUBAGENTS_ACTIVITY
      ? [(event.content as { waitingOn: number }).waitingOn]
      : [],
  );
}

function progress() {
  const tracker = createSubagentProgress({
    storable: (text) => text.replace('sk-secret', '[redacted]'),
    now: () => 42,
  });
  const all: RunEvent[] = [];
  const see = (...outputs: ProviderOutput[]) => {
    const events = outputs.flatMap((output) => tracker.observe(output));
    all.push(...events);
    return events;
  };
  return { see, all };
}

describe('sub-agent progress', () => {
  it('records a sub-agent with its name, redacted task, parent and start time', () => {
    const { see } = progress();
    see(started('a'));
    const [event] = see(started('b', 'a'));
    expect(event).toMatchObject({
      type: EventType.SUBAGENT_STARTED,
      subagentRunId: 'b',
      name: 'name b',
      description: 'task with [redacted]',
      parentSubagentRunId: 'a',
      timestamp: 42,
      metadata: { spark: { ownSubagent: true } },
    });
  });

  it('records how each sub-agent ended', () => {
    const { see } = progress();
    see(started('a'), started('b'), started('c'));
    expect(see({ kind: 'subagent_finished', id: 'a', state: 'done' })[0]).toMatchObject({
      type: EventType.SUBAGENT_FINISHED,
      subagentRunId: 'a',
      timestamp: 42,
    });
    expect(see({ kind: 'subagent_finished', id: 'b', state: 'failed' })[0]).toMatchObject({
      type: EventType.SUBAGENT_ERROR,
      code: 'failed',
    });
    expect(see({ kind: 'subagent_finished', id: 'c', state: 'cancelled' })[0]).toMatchObject({
      type: EventType.SUBAGENT_ERROR,
      code: 'cancelled',
    });
    expect(see({ kind: 'subagent_finished', id: 'c', state: 'cancelled' })).toEqual([]);
  });

  it('says the main agent waits only while it has no step of its own open', () => {
    const { see, all } = progress();
    see(started('a'));
    see({ kind: 'step_started', name: 'Starting a subagent', tool: true, subagent: 'a' });
    see({ kind: 'step_finished', name: 'Starting a subagent', subagent: 'a' });
    see(started('b'));
    see({ kind: 'step_started', name: 'Read a.ts', tool: true, subagent: 'a' });
    see({ kind: 'step_started', name: 'Thinking' });
    see({ kind: 'step_finished', name: 'Thinking' });
    see({ kind: 'subagent_finished', id: 'a', state: 'done' });
    see({ kind: 'subagent_finished', id: 'b', state: 'done' });
    expect(waits(all)).toEqual([1, 2, 0, 2, 1, 0]);
  });

  it('keeps saying the main agent waits while its only open step is the wait itself', () => {
    const { see, all } = progress();
    see(started('a'));
    see({ kind: 'step_started', name: 'Waiting for sub-agents', tool: true, waits: true });
    see({ kind: 'step_finished', name: 'Waiting for sub-agents', tool: true, waits: true });
    see({ kind: 'step_started', name: 'Allowed: Edit a.ts', subagent: 'a' });
    see({ kind: 'step_finished', name: 'Allowed: Edit a.ts', subagent: 'a' });
    expect(waits(all)).toEqual([1]);
  });

  it('stores what a sub-agent did and used, with its words redacted', () => {
    const { see } = progress();
    see(started('a'));
    const [event] = see({
      kind: 'subagent_report',
      id: 'a',
      report: {
        usage: { tokens: 3400, toolUses: 7, input: 3000, output: 400, costUsd: 0.04 },
        files: ['/work/a.ts'],
        commands: ['echo sk-secret'],
        message: 'The key is sk-secret',
      },
    });
    expect(event).toEqual({
      type: EventType.CUSTOM,
      name: SUBAGENT_REPORT,
      value: {
        id: 'a',
        usage: { tokens: 3400, toolUses: 7, costUsd: 0.04 },
        files: ['/work/a.ts'],
        commands: ['echo [redacted]'],
        message: 'The key is [redacted]',
      },
    });
  });

  it('says nothing about waiting in a turn without sub-agents', () => {
    const { see, all } = progress();
    see({ kind: 'step_started', name: 'Thinking' }, { kind: 'step_finished', name: 'Thinking' });
    expect(all).toEqual([]);
  });

  it('waits on background work with its names cut to what can be stored', () => {
    const { see } = progress();
    const long = `sleep 60; ${'x'.repeat(400)} sk-secret`;
    const [event] = see({ kind: 'background_work', agents: 0, tasks: 1, names: [long] });
    const content = (event as unknown as { content: { background: { names: string[] } } }).content;
    expect(content.background.names[0]).toHaveLength(200);
    expect(content).toMatchObject({ waitingOn: 1, background: { agents: 0, tasks: 1 } });
    expect(see({ kind: 'background_work', agents: 0, tasks: 0, names: [] })).toEqual([
      expect.objectContaining({ content: { waitingOn: 0 } }),
    ]);
  });

  it('keeps waiting on background work while the main agent only waits for its output', () => {
    const { see, all } = progress();
    see({ kind: 'background_work', agents: 1, tasks: 1, names: ['Builder', 'CI'] });
    const wait = { name: 'TaskOutput', tool: true, waits: true } as const;
    see({ kind: 'step_started', ...wait });
    see({ kind: 'step_started', name: 'Read routes.ts', tool: true });
    see({ kind: 'step_finished', name: 'Read routes.ts', tool: true });
    see({ kind: 'step_finished', ...wait });
    expect(waits(all)).toEqual([2, 0, 2]);
  });

  it('waits only between the main agent saying it stopped and saying it works again', () => {
    const { see, all } = progress();
    const work = { kind: 'background_work' as const, agents: 1, tasks: 0, names: ['CI'] };
    const read = { name: 'Read a.ts', tool: true } as const;
    see({ kind: 'main_agent', working: true }, started('a'));
    see({ kind: 'step_started', ...read }, { kind: 'step_finished', ...read });
    see({ kind: 'text_delta', delta: 'I will report back.' });
    expect(waits(all)).toEqual([]);
    see({ kind: 'main_agent', working: false }, work);
    see({ kind: 'step_started', name: 'Read b.ts', tool: true, subagent: 'a' });
    expect(waits(all)).toEqual([1, 1]);
    see({ kind: 'main_agent', working: true });
    see({ ...work, agents: 0, names: [] });
    expect(waits(all)).toEqual([1, 1, 0, 0]);
  });

  it('waits while a working main agent only waits for a task’s output', () => {
    const { see, all } = progress();
    const wait = { name: 'TaskOutput', tool: true, waits: true } as const;
    see({ kind: 'main_agent', working: true }, started('a'));
    see({ kind: 'step_started', ...wait });
    see({ kind: 'step_finished', ...wait });
    expect(waits(all)).toEqual([1, 0]);
  });

  it('judges an agent that does not say when it stops by its steps and the phase of its text', () => {
    const { see, all } = progress();
    const read = { name: 'Read a.ts', tool: true } as const;
    see({ kind: 'text_delta', delta: 'I will start one.', phase: 'commentary' });
    see(started('a'));
    see({ kind: 'step_started', ...read }, { kind: 'step_finished', ...read });
    expect(waits(all)).toEqual([]);
    see({ kind: 'step_started', name: 'Waiting for sub-agents', tool: true, waits: true });
    see({ kind: 'step_finished', name: 'Waiting for sub-agents', tool: true, waits: true });
    see({ kind: 'text_delta', delta: 'One more look.', phase: 'commentary' });
    see({ kind: 'text_delta', delta: 'It still runs.', phase: 'final' });
    expect(waits(all)).toEqual([1, 0, 1]);
  });

  it('waits after text without a phase, since that may be all the agent says', () => {
    const { see, all } = progress();
    see(started('a'));
    see({ kind: 'text_delta', delta: 'Started. I will report back.' });
    expect(waits(all)).toEqual([1]);
  });

  it('counts a scheduled wakeup as one thing the turn waits on, with its time', () => {
    const { see } = progress();
    const wakesAt = 1_792_680_480_000;
    expect(see({ kind: 'background_work', agents: 0, tasks: 0, names: [], wakesAt })).toEqual([
      expect.objectContaining({
        content: { waitingOn: 1, background: { agents: 0, tasks: 0, names: [], wakesAt } },
      }),
    ]);
    expect(see({ kind: 'background_work', agents: 0, tasks: 0, names: [] })).toEqual([
      expect.objectContaining({ content: { waitingOn: 0 } }),
    ]);
  });

  it('stores a background task without its output path and with its text redacted', () => {
    const { see } = progress();
    const events = see({
      kind: 'background_task',
      task: {
        id: 'b7x',
        title: 'Deploy with sk-secret',
        command: 'deploy --token sk-secret',
        outputFile: '/tmp/x/tasks/b7x.output',
        canStop: true,
        state: 'running',
        startedAt: 7,
      },
    });
    expect(events).toEqual([
      {
        type: EventType.CUSTOM,
        name: BACKGROUND_TASK,
        value: {
          id: 'b7x',
          title: 'Deploy with [redacted]',
          command: 'deploy --token [redacted]',
          state: 'running',
          canStop: true,
          hasOutput: true,
          startedAt: 7,
        },
      },
    ]);
  });
});
