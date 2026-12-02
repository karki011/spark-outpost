import { appendFile, mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as acp from '@agentclientprotocol/sdk/unstable';

type Say = (chunk: string, messageId?: string) => Promise<void>;

export const SHELL_TASK_TRIGGER = '#backgroundshell';
const FOREVER_TRIGGER = '#backgroundshellforever';
const TASK_ID = 'shell-1';
const CALL_ID = 'shell-call';
const LINES = 40;
const LINE_MS = Number(process.env.FAKE_ACP_SHELL_LINE_MS ?? 400);
const STOP_METHOD = '_session/async_task/stop';

interface Running {
  client: acp.AgentContext;
  rootId: string;
  stopped: boolean;
}

let running: Running | null = null;

function sender(client: acp.AgentContext) {
  return (sessionId: string, update: unknown) =>
    client.notify(acp.methods.client.session.update, { sessionId, update } as never);
}

async function cycleEnd(client: acp.AgentContext, rootId: string, text: string): Promise<void> {
  const send = sender(client);
  await send(rootId, {
    sessionUpdate: 'agent_message_chunk',
    messageId: `m-${TASK_ID}-${Date.now()}`,
    content: { type: 'text', text },
  });
  await send(rootId, {
    sessionUpdate: 'usage_update',
    used: 2_000,
    size: 1_000_000,
    cost: { amount: 0.1, currency: 'USD' },
    _meta: { '_claude/origin': { kind: 'task-notification' } },
  });
}

async function writeLines(task: Running, path: string, forever: boolean): Promise<void> {
  const send = sender(task.client);
  for (let line = 1; forever || line <= LINES; line += 1) {
    if (task.stopped) return;
    const shown = Math.min(line, LINES);
    await appendFile(path, `\u001b[32m✓\u001b[0m [${shown}/${LINES}] keeps test ${shown}\n`);
    await delay(LINE_MS);
  }
  if (task.stopped) return;
  await appendFile(path, `\n      Tests  ${LINES} passed (${LINES})\n`);
  running = null;
  await send(task.rootId, {
    sessionUpdate: 'async_task_state_update',
    asyncTaskId: TASK_ID,
    state: 'completed',
    summary: 'Background command "Run the database tests" completed (exit code 0)',
  });
  await cycleEnd(task.client, task.rootId, 'The database tests passed.');
}

export async function shellTaskTurn(
  client: acp.AgentContext,
  rootId: string,
  text: string,
  say: Say,
): Promise<acp.StopReason> {
  const send = sender(client);
  const folder = await mkdtemp(join(tmpdir(), 'spark-fake-shell-'));
  await mkdir(join(folder, 'tasks'));
  const path = join(folder, 'tasks', `${TASK_ID}.output`);
  await appendFile(path, '');
  await say('I moved the database tests to the background. ');
  const call = { toolCallId: CALL_ID, title: 'pnpm test:db', kind: 'execute' as const };
  const rawInput = { command: 'pnpm test:db', description: 'Run the database tests' };
  await send(rootId, { sessionUpdate: 'tool_call', ...call, status: 'in_progress', rawInput });
  await send(rootId, {
    sessionUpdate: 'async_task_spawned',
    asyncTaskId: TASK_ID,
    name: 'Run the database tests',
    taskType: 'shell',
    description: 'Run the database tests',
    showInTranscript: true,
    canStop: true,
    toolCallId: CALL_ID,
  });
  await send(rootId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: CALL_ID,
    status: 'completed',
  });
  await send(rootId, {
    sessionUpdate: 'async_task_progress',
    asyncTaskId: TASK_ID,
    outputFilePath: path,
  });
  const task: Running = { client, rootId, stopped: false };
  running = task;
  void writeLines(task, path, text.includes(FOREVER_TRIGGER));
  return 'end_turn';
}

async function stopShellTask(params: { asyncTaskId?: unknown }): Promise<{ stopped: boolean }> {
  const task = running;
  if (!task || params.asyncTaskId !== TASK_ID) return { stopped: false };
  task.stopped = true;
  running = null;
  await sender(task.client)(task.rootId, {
    sessionUpdate: 'async_task_state_update',
    asyncTaskId: TASK_ID,
    state: 'stopped',
  });
  await cycleEnd(task.client, task.rootId, 'You stopped the database tests.');
  return { stopped: true };
}

type FakeAgent = ReturnType<typeof acp.agent>;

export function withShellTaskStop(agent: FakeAgent): FakeAgent {
  return agent.onRequest(
    STOP_METHOD,
    { parse: (value: unknown) => (value ?? {}) as { asyncTaskId?: unknown } },
    (ctx) => stopShellTask(ctx.params),
  );
}
