import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderOutput } from '../../providers/provider.ts';
import {
  createBackgroundPullWatch,
  readTaskOutputPulls,
  type TaskOutputReader,
} from './background-pulls.ts';
import { createSubagentRouter } from './subagent-stream.ts';

const ROOT = 'root';
const TASK_FILE = '/private/tmp/claude-501/work/session/tasks/b7x2.output';
const PR_ONE = 'https://github.com/Cloudzero/feature-web-apps/pull/2933';
const PR_TWO = 'https://github.com/Cloudzero/feature-web-apps/pull/2934';

type Update = Record<string, unknown>;

async function feed(updates: Update[], read: TaskOutputReader): Promise<ProviderOutput[]> {
  const route = createSubagentRouter();
  const watch = createBackgroundPullWatch(read);
  const outputs: ProviderOutput[] = [];
  for (const update of updates) {
    const routed = route({ method: 'session/update', params: { sessionId: ROOT, update } }) as {
      params: { update: SessionUpdate };
    } | null;
    if (routed) outputs.push(...(await watch.see(routed.params.update)));
  }
  return outputs;
}

const opens = (command: string): Update => ({
  sessionUpdate: 'tool_call',
  toolCallId: 'call-pr',
  title: 'Terminal',
  kind: 'execute',
  status: 'pending',
  rawInput: { command },
});

const backgrounded = (file = TASK_FILE): Update => ({
  sessionUpdate: 'tool_call_update',
  toolCallId: 'call-pr',
  status: 'completed',
  content: [
    {
      type: 'content',
      content: {
        type: 'text',
        text: `Command running in background with ID: b7x2. Output is being written to: ${file}`,
      },
    },
  ],
  _meta: { claudeCode: { toolResponse: { backgroundTaskId: 'b7x2' } } },
});

const spawned: Update = {
  sessionUpdate: 'async_task_spawned',
  asyncTaskId: 'b7x2',
  name: 'gh pr create',
  toolCallId: 'call-pr',
};

const ended: Update = {
  sessionUpdate: 'async_task_state_update',
  asyncTaskId: 'b7x2',
  state: 'completed',
};

const prLink = (url: string, extra: Partial<ProviderOutput> = {}) => ({
  kind: 'link',
  url,
  title: url.replace(/^https:\/\/github\.com\/(.+)\/pull\/(\d+)$/, '$1#$2'),
  source: 'tool_output',
  ...extra,
});

describe('pull requests a backgrounded command opened', () => {
  it('come from the task output once the task ends, every one of them', async () => {
    const read = vi.fn(async () => `To github.com:x\n${PR_ONE}\nWarning\n${PR_TWO}\n`);
    const outputs = await feed(
      [opens('git push -u origin HEAD && gh pr create --fill'), backgrounded(), spawned, ended],
      read,
    );
    expect(read).toHaveBeenCalledWith(TASK_FILE);
    expect(outputs).toEqual([prLink(PR_ONE), prLink(PR_TWO)]);
  });

  it('carry the head the command named when it printed one pull request', async () => {
    const outputs = await feed(
      [opens('gh pr create --head CP-52583-projects-rename --fill'), backgrounded(), ended],
      async () => `${PR_ONE}\n`,
    );
    expect(outputs).toEqual([prLink(PR_ONE, { head: 'CP-52583-projects-rename' })]);
  });

  it('come from the agent reading the task output, and are not repeated at its end', async () => {
    const read = vi.fn(async () => `${PR_ONE}\n`);
    const outputs = await feed(
      [
        opens('gh pr create --fill'),
        backgrounded(),
        spawned,
        {
          sessionUpdate: 'tool_call',
          toolCallId: 'call-read',
          title: 'TaskOutput',
          status: 'pending',
          rawInput: { task_id: 'b7x2', block: true },
        },
        {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'call-read',
          status: 'completed',
          rawOutput: { output: `Creating pull request\n${PR_ONE}\n` },
        },
        ended,
      ],
      read,
    );
    expect(outputs).toEqual([prLink(PR_ONE)]);
  });

  it('take the output file from the task when the tool result did not name it', async () => {
    const read = vi.fn(async () => `${PR_ONE}\n`);
    const quiet = { ...backgrounded(), content: [] };
    await feed(
      [opens('gh pr create --fill'), quiet, { ...spawned, outputFilePath: TASK_FILE }, ended],
      read,
    );
    expect(read).toHaveBeenCalledWith(TASK_FILE);
  });

  it('never read a file that is not that task’s output', async () => {
    const read = vi.fn(async () => `${PR_ONE}\n`);
    const outputs = await feed(
      [
        opens('gh pr create --fill'),
        backgrounded('/Users/me/.ssh/id_rsa'),
        { ...spawned, outputFilePath: '/private/tmp/x/tasks/other.output' },
        ended,
      ],
      read,
    );
    expect(read).not.toHaveBeenCalled();
    expect(outputs).toEqual([]);
  });

  it('are not looked for in a background command that opens none', async () => {
    const read = vi.fn(async () => `${PR_ONE}\n`);
    const outputs = await feed([opens('npm test'), backgrounded(), spawned, ended], read);
    expect(read).not.toHaveBeenCalled();
    expect(outputs).toEqual([]);
  });
});

describe('reading a task output', () => {
  let folder: string | null = null;

  afterEach(async () => {
    if (folder) await rm(folder, { recursive: true, force: true });
    folder = null;
  });

  it('finds every pull request in a long output, across chunk edges, and none in a missing file', async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'spark-task-output-'));
    await mkdir(path.join(folder, 'tasks'));
    const file = path.join(folder, 'tasks', 'b7x2.output');
    const first = `Created ${PR_ONE}\n`;
    const straddling = 'y'.repeat(64 * 1024 - first.length - 20);
    const third = 'https://github.com/Cloudzero/feature-web-apps/pull/2935';
    await writeFile(file, `${first}${straddling}${PR_TWO}\n${'x'.repeat(300 * 1024)}\n${third}`);
    expect((await readTaskOutputPulls(file))?.split('\n')).toEqual([PR_ONE, PR_TWO, third]);
    expect(await readTaskOutputPulls(path.join(folder, 'tasks', 'gone.output'))).toBeNull();
  });
});
