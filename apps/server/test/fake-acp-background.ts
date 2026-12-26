import { setTimeout as delay } from 'node:timers/promises';
import * as acp from '@agentclientprotocol/sdk/unstable';
import { SHELL_TASK_TRIGGER, shellTaskTurn } from './fake-acp-shell-task.ts';

type Say = (chunk: string, messageId?: string) => Promise<void>;

export const BACKGROUND_TRIGGER = '#background';
const FOREVER_TRIGGER = '#backgroundforever';
const LATER_MS = Number(process.env.FAKE_ACP_BACKGROUND_MS ?? 400);

function sender(client: acp.AgentContext) {
  return (sessionId: string, update: unknown) =>
    client.notify(acp.methods.client.session.update, { sessionId, update } as never);
}

const CYCLE_REQUEST = {
  input_tokens: 10,
  output_tokens: 20,
  cache_read_input_tokens: 30,
  cache_creation_input_tokens: 40,
};
const PROMPT_REQUEST = {
  input_tokens: 120,
  output_tokens: 60,
  cache_read_input_tokens: 100,
  cache_creation_input_tokens: 0,
};

const reportRequest = (client: acp.AgentContext, id: string, usage: typeof CYCLE_REQUEST) =>
  client.notify('_claude/sdkMessage', {
    message: {
      type: 'assistant',
      parent_tool_use_id: null,
      message: { id, model: 'claude-opus-5-5', usage },
    },
  });

async function cycleEnd(client: acp.AgentContext, rootId: string): Promise<void> {
  await reportRequest(client, 'msg-background', CYCLE_REQUEST);
  await sender(client)(rootId, {
    sessionUpdate: 'usage_update',
    used: 2_000,
    size: 1_000_000,
    cost: { amount: 0.5, currency: 'USD' },
    _meta: { '_claude/origin': { kind: 'task-notification' } },
  });
}

async function reportLater(client: acp.AgentContext, rootId: string): Promise<void> {
  const send = sender(client);
  await delay(LATER_MS);
  await send(rootId, {
    sessionUpdate: 'async_task_state_update',
    asyncTaskId: 'task-1',
    state: 'completed',
  });
  await send(rootId, {
    sessionUpdate: 'subagent_spawned',
    subagentSessionId: 'bg-1:generation:2',
    name: 'Schema',
    task: '<task-notification>done</task-notification>',
    capabilities: {},
  });
  await send(rootId, {
    sessionUpdate: 'subagent_state_update',
    subagentSessionId: 'bg-1:generation:2',
    state: 'completed',
  });
  await send(rootId, {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'm-later',
    content: { type: 'text', text: 'Schema finished: turns live in events.' },
  });
  await cycleEnd(client, rootId);
}

export const CYCLE_TRIGGER = '#ownfollowup';
export const NO_CYCLE_END_TRIGGER = '#nocycleend';
const TASKS_TRIGGER = '#withtasks';
const TASK_MS = 6_000;
export const LONG_ANSWER_TRIGGER = '#longanswer';
const CYCLE_USAGE = {
  totalTokens: 100,
  inputTokens: 10,
  outputTokens: 20,
  cachedReadTokens: 30,
  cachedWriteTokens: 40,
};

interface Cycle {
  folds: boolean;
  prompts: string[];
  ended: Promise<void>;
}

let cycle: Cycle | null = null;

function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

export async function foldedIntoCycle(
  client: acp.AgentContext,
  text: string,
  signal: AbortSignal,
): Promise<(acp.PromptResponse & { usage: acp.Usage }) | null> {
  const running = cycle;
  if (!running) return null;
  if (running.folds) running.prompts.push(text);
  const folded = running.folds;
  await Promise.race([running.ended, aborted(signal)]);
  if (folded) return { stopReason: 'end_turn', usage: CYCLE_USAGE };
  await reportRequest(client, 'msg-prompt', PROMPT_REQUEST);
  return null;
}

async function followUpCycle(
  client: acp.AgentContext,
  rootId: string,
  text: string,
): Promise<void> {
  const send = sender(client);
  const besideTasks = text.includes(TASKS_TRIGGER);
  const endTask = (asyncTaskId: string) =>
    send(rootId, { sessionUpdate: 'async_task_state_update', asyncTaskId, state: 'completed' });
  await delay(besideTasks ? TASK_MS : 100);
  if (besideTasks) await endTask('own-task-1');
  let end: () => void = () => undefined;
  const running: Cycle = {
    folds: true,
    prompts: [],
    ended: new Promise((resolve) => {
      end = resolve;
    }),
  };
  cycle = running;
  await send(rootId, {
    sessionUpdate: 'tool_call',
    toolCallId: 'followup-1',
    title: 'sleep',
    kind: 'execute',
    status: 'in_progress',
  });
  await delay(besideTasks ? TASK_MS : LATER_MS);
  await send(rootId, {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'followup-1',
    status: 'completed',
  });
  await send(rootId, {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'm-followup',
    content: { type: 'text', text: 'FIRST-DONE.' },
  });
  running.folds = false;
  if (text.includes(LONG_ANSWER_TRIGGER)) await delay(LATER_MS);
  for (const prompt of running.prompts) {
    await send(rootId, {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'm-followup',
      content: { type: 'text', text: ` prompt=${prompt}` },
    });
  }
  if (besideTasks) await endTask('own-task-2');
  if (!text.includes(NO_CYCLE_END_TRIGGER)) await cycleEnd(client, rootId);
  cycle = null;
  end();
}

export async function ownFollowUpTurn(
  client: acp.AgentContext,
  rootId: string,
  text: string,
  say: Say,
): Promise<acp.StopReason> {
  const send = sender(client);
  await send(rootId, {
    sessionUpdate: 'subagent_spawned',
    subagentSessionId: 'own-1',
    name: 'Helper',
    task: 'Help',
    capabilities: {},
  });
  await send(rootId, {
    sessionUpdate: 'subagent_state_update',
    subagentSessionId: 'own-1',
    state: 'completed',
  });
  for (const id of text.includes(TASKS_TRIGGER) ? ['own-task-1', 'own-task-2'] : []) {
    await send(rootId, {
      sessionUpdate: 'async_task_spawned',
      asyncTaskId: id,
      name: id,
      taskType: 'shell',
      description: id,
      showInTranscript: false,
      canStop: true,
    });
  }
  await say('Started. ');
  void followUpCycle(client, rootId, text);
  return 'end_turn';
}

export const LATER_TRIGGER = '#later';
export const HANDBACK_TRIGGER = '#handback';

async function writeUpLater(client: acp.AgentContext, rootId: string): Promise<void> {
  const send = sender(client);
  await delay(LATER_MS);
  await send(rootId, {
    sessionUpdate: 'usage_update',
    used: 1_500,
    size: 1_000_000,
    _meta: { '_claude/origin': { kind: 'task-notification' } },
  });
  await send(rootId, {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'm-write-up',
    content: { type: 'text', text: 'All reports are in.' },
  });
  await cycleEnd(client, rootId);
}

export async function handbackTurn(
  client: acp.AgentContext,
  rootId: string,
  text: string,
  say: Say,
): Promise<acp.StopReason> {
  const send = sender(client);
  await send(rootId, {
    sessionUpdate: 'subagent_spawned',
    subagentSessionId: 'hb-1',
    name: 'Report',
    task: 'Write the report',
    capabilities: {},
  });
  await send(rootId, {
    sessionUpdate: 'subagent_state_update',
    subagentSessionId: 'hb-1',
    state: 'completed',
  });
  await say('Waiting for the report. ');
  if (!text.includes('#handbackquiet')) void writeUpLater(client, rootId);
  return 'end_turn';
}

async function wakeLater(
  client: acp.AgentContext,
  rootId: string,
  text: string,
  cwd: string,
): Promise<void> {
  const send = sender(client);
  await delay(LATER_MS);
  if (text.includes('#laterlead')) await cycleEnd(client, rootId);
  let checked = 'checked';
  if (text.includes('#laterwrite')) {
    await client.request(acp.methods.client.fs.writeTextFile, {
      sessionId: rootId,
      path: `${cwd}/later.txt`,
      content: 'written later\n',
    });
    checked = 'wrote later.txt';
  }
  if (text.includes('#laterask')) {
    const toolCall = { toolCallId: 'later-1', title: 'Write later.txt', kind: 'edit' as const };
    await send(rootId, { sessionUpdate: 'tool_call', ...toolCall, status: 'pending' });
    const answer = await client.request(acp.methods.client.session.requestPermission, {
      sessionId: rootId,
      toolCall: { ...toolCall, status: 'pending' },
      options: [
        { optionId: 'yes', name: 'Yes', kind: 'allow_once' },
        { optionId: 'no', name: 'No', kind: 'reject_once' },
      ],
    });
    checked = answer.outcome.outcome === 'selected' ? answer.outcome.optionId : 'cancelled';
  }
  await send(rootId, {
    sessionUpdate: 'agent_message_chunk',
    messageId: 'm-wake',
    content: { type: 'text', text: `Woke up on my own: ${checked}.` },
  });
  await cycleEnd(client, rootId);
}

export async function laterTurn(
  client: acp.AgentContext,
  rootId: string,
  text: string,
  say: Say,
  cwd: string,
): Promise<acp.StopReason> {
  await say("I'll check back on my own.");
  void wakeLater(client, rootId, text, cwd);
  return 'end_turn';
}

export async function backgroundTurn(
  client: acp.AgentContext,
  rootId: string,
  text: string,
  say: Say,
): Promise<acp.StopReason> {
  if (text.includes(SHELL_TASK_TRIGGER)) return shellTaskTurn(client, rootId, text, say);
  const send = sender(client);
  await say('Started the schema agent. ');
  await send(rootId, {
    sessionUpdate: 'subagent_spawned',
    subagentSessionId: 'bg-1',
    name: 'Schema',
    task: 'Check how turns are stored',
    capabilities: {},
  });
  await send(rootId, {
    sessionUpdate: 'async_task_spawned',
    asyncTaskId: 'task-1',
    name: 'sleep 60',
    taskType: 'shell',
    description: 'sleep 60',
    showInTranscript: false,
    canStop: true,
  });
  await send('bg-1', {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'bg-call',
    status: 'completed',
    _meta: { claudeCode: { toolName: 'Bash', toolResponse: { backgroundTaskId: 'task-1' } } },
  });
  await send(rootId, {
    sessionUpdate: 'subagent_state_update',
    subagentSessionId: 'bg-1',
    state: 'completed',
  });
  await say("I'll send the write-up once it reports.");
  if (!text.includes(FOREVER_TRIGGER)) void reportLater(client, rootId);
  return 'end_turn';
}
