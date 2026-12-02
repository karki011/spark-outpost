import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import { startsAgentCycle } from './agent-cycle.ts';
import { createBackgroundWork } from './background-work.ts';
import { createSubagentRouter } from './subagent-stream.ts';

const ROOT = 'root';
const PATH = '/tmp/claude-501/project/session/tasks/b7x.output';

function routed(updates: Record<string, unknown>[]): SessionUpdate[] {
  const route = createSubagentRouter();
  return updates.flatMap((update) => {
    const out = route({ method: 'session/update', params: { sessionId: ROOT, update } }) as {
      params: { update: SessionUpdate };
    } | null;
    return out ? [out.params.update] : [];
  });
}

function records(updates: Record<string, unknown>[], clock = () => 1_000) {
  const work = createBackgroundWork(clock);
  for (const update of routed(updates)) work.see(update);
  return work;
}

const bashCall = {
  sessionUpdate: 'tool_call',
  toolCallId: 'call-1',
  title: 'Bash',
  rawInput: { command: 'gh pr checks 461 --watch', description: 'Wait for checks' },
};
const spawned = {
  sessionUpdate: 'async_task_spawned',
  asyncTaskId: 'b7x',
  name: 'Wait for checks',
  taskType: 'shell',
  description: 'Wait for checks',
  canStop: true,
  toolCallId: 'call-1',
};

describe('background task records', () => {
  it('keeps the description, command, stop support and a late output file', () => {
    const work = records([
      bashCall,
      spawned,
      { sessionUpdate: 'async_task_progress', asyncTaskId: 'b7x', outputFilePath: PATH },
    ]);
    expect(work.changedTasks()).toEqual([
      {
        id: 'b7x',
        title: 'Wait for checks',
        command: 'gh pr checks 461 --watch',
        toolCallId: 'call-1',
        outputFile: PATH,
        canStop: true,
        state: 'running',
        startedAt: 1_000,
      },
    ]);
    expect(work.changedTasks()).toEqual([]);
  });

  it('records the end state, the summary and the exit code it carries', () => {
    let now = 1_000;
    const work = records(
      [
        bashCall,
        spawned,
        {
          sessionUpdate: 'async_task_state_update',
          asyncTaskId: 'b7x',
          state: 'failed',
          summary: 'Background command failed (exit code 1)',
          outputFilePath: PATH,
        },
      ],
      () => (now += 500),
    );
    const [task] = work.changedTasks();
    expect(task).toMatchObject({
      state: 'failed',
      canStop: false,
      summary: 'Background command failed (exit code 1)',
      exitCode: 1,
      outputFile: PATH,
    });
    expect(task!.endedAt).toBeGreaterThan(task!.startedAt);
  });

  it('hides monitors and autonomous turns but still counts a monitor as running', () => {
    const work = records([
      { sessionUpdate: 'async_task_spawned', asyncTaskId: 'm1', name: 'tail', taskType: 'monitor' },
      { sessionUpdate: 'async_task_spawned', asyncTaskId: 't1', name: 'Turn', taskType: 'turn' },
    ]);
    expect(work.changedTasks()).toEqual([]);
    expect(work.count().tasks).toBe(1);
  });

  it('keeps a progress beat from starting an agent cycle', () => {
    const [beat] = routed([
      { sessionUpdate: 'async_task_progress', asyncTaskId: 'b7x', outputFilePath: PATH },
    ]);
    expect(beat).toBeDefined();
    expect(startsAgentCycle(beat!)).toBe(false);
    expect(
      routed([{ sessionUpdate: 'async_task_progress', asyncTaskId: 'b7x', summary: 'x' }]),
    ).toEqual([]);
  });
});
