import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput } from '../../providers/provider.ts';
import { createSubagentProgress } from '../../workflow/subagent-progress.ts';
import { createTurnMapper } from './subagent-updates.ts';
import { createThreadMainAgent } from './thread-status.ts';

const status = (type: string, meta = {}): SessionUpdate => ({
  sessionUpdate: 'session_info_update',
  _meta: { codex: { threadStatus: { type } }, ...meta },
});
const said: SessionUpdate = {
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'On it' },
};
const spawned: SessionUpdate = {
  sessionUpdate: 'session_info_update',
  _meta: {
    sparkSubagent: { event: 'spawned', id: 'a', parentId: null, name: 'Builder', task: 'Build' },
  },
};
const command: SessionUpdate = {
  sessionUpdate: 'tool_call',
  toolCallId: 'c',
  title: 'sleep 60',
  kind: 'execute',
  status: 'in_progress',
};
const leftRunning: SessionUpdate = {
  sessionUpdate: 'session_info_update',
  _meta: { sparkSubagent: { event: 'task', id: 't', ended: false, info: { toolCallId: 'c' } } },
};
const ended = (toolCallId: string): SessionUpdate => ({
  sessionUpdate: 'tool_call_update',
  toolCallId,
  status: 'completed',
});
const waitTool = (title: string): SessionUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: 'w',
  title,
  kind: 'other',
  status: 'in_progress',
  rawInput: { senderThreadId: 'root', receiverThreadIds: [], agentsStates: {} },
});

function codex() {
  const mapper = createTurnMapper('Codex', false);
  const progress = createSubagentProgress({ storable: (text) => text });
  let waitingOn = 0;
  const show = (outputs: ProviderOutput[]) => {
    for (const event of outputs.flatMap((output) => progress.observe(output))) {
      const content = 'content' in event ? event.content : null;
      if (content && typeof content === 'object' && 'waitingOn' in content)
        waitingOn = Number(content.waitingOn);
    }
  };
  const main = createThreadMainAgent(show);
  const see = (...updates: SessionUpdate[]) => {
    for (const update of updates) {
      main.see(update);
      show(mapper.map(update));
    }
    return waitingOn;
  };
  return { see };
}

describe("Codex's own thread status", () => {
  it('keeps the main agent at work while it writes or thinks beside a sub-agent', () => {
    const { see } = codex();
    expect(see(status('active'), spawned)).toBe(0);
    expect(see(said)).toBe(0);
  });

  it('waits once Codex is idle, even while a command it left running is still open', () => {
    const { see } = codex();
    see(status('active'), spawned, command);
    expect(see(status('idle'))).toBe(1);
  });

  it('works again when a message starts another turn beside the same sub-agent', () => {
    const { see } = codex();
    see(status('active'), spawned, status('idle'));
    expect(see(status('active'))).toBe(0);
    expect(see(said, status('idle'))).toBe(1);
  });

  it('waits while Codex only waits for its sub-agents with its wait tool', () => {
    const { see } = codex();
    see(status('active'), spawned);
    expect(see(waitTool('wait'))).toBe(1);
  });

  it('waits with its wait tool although it left a command running, and not once it works again', () => {
    const { see } = codex();
    see(status('active'), spawned, command, leftRunning, waitTool('wait'));
    expect(see(ended('c'))).toBe(1);
    expect(see(ended('w'), { ...command, toolCallId: 'd' })).toBe(0);
  });

  it('counts a command Codex waits for itself as its own work', () => {
    const { see } = codex();
    see(status('active'), spawned, command);
    expect(see(waitTool('wait'))).toBe(0);
  });

  it('does not take another tool with the same title for the wait tool', () => {
    const { see } = codex();
    see(status('active'), spawned);
    expect(see({ ...command, title: 'wait' })).toBe(0);
  });

  it("ignores a sub-agent's status and one it does not know", () => {
    const states: ProviderOutput[] = [];
    const main = createThreadMainAgent((outputs) => states.push(...outputs));
    main.see(status('idle', { sparkSubagent: { event: 'update', id: 'a' } }));
    main.see(status('notLoaded'));
    main.see(status('active'));
    main.see(status('active'));
    expect(states).toEqual([{ kind: 'main_agent', working: true }]);
  });
});
