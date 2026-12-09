import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../../providers/provider.ts';
import { createBackgroundPullWatch } from './background-pulls.ts';
import { createCommandTracker } from './command-output.ts';
import { createSubagentCommandTracker } from './subagent-commands.ts';
import { createSubagentRouter } from './subagent-stream.ts';
import { createTurnMapper } from './subagent-updates.ts';
import { updateSink, type UpdateSink } from './update-sink.ts';

const PR = 'https://github.com/o/r/pull/41';
const TASK_FILE = '/private/tmp/claude-501/work/session/tasks/b9.output';

function harness(taskOutput: string | null = null) {
  const route = createSubagentRouter();
  const pushed: ProviderOutput[] = [];
  const sink = updateSink({
    agentName: 'Fake',
    live: {
      adopt: () => {},
      adoptMode: () => {},
      options: () => [],
    } as unknown as UpdateSink['live'],
    mapper: createTurnMapper('Fake', false),
    ranModel: { see: () => [] },
    commands: createCommandTracker(false),
    subagentCommands: createSubagentCommandTracker(false),
    rails: null,
    flagsRails: false,
    webReads: { see: () => [] } as unknown as UpdateSink['webReads'],
    backgroundPulls: createBackgroundPullWatch(async () => taskOutput),
    push: (outputs) => pushed.push(...outputs),
  });
  const send = async (sessionId: string, update: Record<string, unknown>) => {
    const message = route({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId, update },
    });
    if (message === null) return;
    await sink((message as { params: { update: SessionUpdate } }).params.update);
  };
  const spawn = () =>
    send('root', {
      sessionUpdate: 'subagent_spawned',
      subagentSessionId: 'child',
      name: 'worker',
      task: 'open the pull request',
    });
  const links = () => pushed.filter((output) => output.kind === 'link');
  return { send, spawn, pushed, links };
}

const runs = (toolCallId: string, command: string) => ({
  sessionUpdate: 'tool_call',
  toolCallId,
  title: 'Terminal',
  kind: 'execute',
  status: 'pending',
  rawInput: { command },
});

const finishes = (toolCallId: string, stdout: string, extra: Record<string, unknown> = {}) => ({
  sessionUpdate: 'tool_call_update',
  toolCallId,
  status: 'completed',
  rawOutput: { stdout },
  ...extra,
});

describe("a sub-agent's commands", () => {
  it('are attributed to the sub-agent apart from a main-agent command with the same call id', async () => {
    const { send, spawn, pushed } = harness();
    await spawn();
    await send('child', runs('t1', 'git push origin feat-x'));
    await send('root', runs('t1', 'git status'));
    await send(
      'child',
      finishes('t1', 'pushed', { rawOutput: { stdout: 'pushed', exit_code: 0 } }),
    );
    const commands = pushed.filter((output) => output.kind.startsWith('command_'));
    expect(commands).toEqual([
      {
        kind: 'command_started',
        id: 'child/t1',
        command: 'git push origin feat-x',
        cwd: null,
        live: false,
        subagent: 'child',
      },
      { kind: 'command_started', id: 't1', command: 'git status', cwd: null, live: false },
      { kind: 'command_output', id: 'child/t1', data: 'pushed' },
      { kind: 'command_finished', id: 'child/t1', failed: false, exitCode: 0 },
    ]);
  });
});

describe("pull requests a sub-agent's commands open", () => {
  it('are links from tool output with the head the command named', async () => {
    const { send, spawn, links } = harness();
    await spawn();
    await send('child', runs('t1', 'gh pr create --head feat-x --fill'));
    await send('child', finishes('t1', `${PR}\n`));
    expect(links()).toEqual([
      { kind: 'link', url: PR, title: 'o/r#41', source: 'tool_output', head: 'feat-x' },
    ]);
  });

  it('are links from tool output when the command ran in the background', async () => {
    const { send, spawn, links } = harness(`${PR}\n`);
    await spawn();
    await send('child', runs('t2', 'gh pr create --head feat-y --fill'));
    await send('child', {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't2',
      status: 'completed',
      content: [
        {
          type: 'content',
          content: {
            type: 'text',
            text: `Command running in background with ID: b9. Output is being written to: ${TASK_FILE}`,
          },
        },
      ],
      _meta: { claudeCode: { toolResponse: { backgroundTaskId: 'b9' } } },
    });
    await send('child', {
      sessionUpdate: 'async_task_spawned',
      asyncTaskId: 'b9',
      name: 'gh pr create',
      toolCallId: 't2',
    });
    await send('child', {
      sessionUpdate: 'async_task_state_update',
      asyncTaskId: 'b9',
      state: 'completed',
    });
    expect(links()).toEqual([
      { kind: 'link', url: PR, title: 'o/r#41', source: 'tool_output', head: 'feat-y' },
    ]);
  });
});
