import type * as acp from '@agentclientprotocol/sdk/unstable';
import { EventType, SUBAGENTS_ACTIVITY } from '@spark-outpost/contracts';
import { describe, expect, it } from 'vitest';
import type { ProviderOutput, ProviderTurn, SteerOutcome } from '../../providers/provider.ts';
import { createSubagentProgress } from '../../workflow/subagent-progress.ts';
import { createAttachmentFolder } from './attachment-files.ts';
import { createBackgroundWork } from './background-work.ts';
import { createTurnMapper } from './subagent-updates.ts';
import { scriptedSession } from './turn-loop.fixture.ts';
import { createRequestLog, runPrompts } from './turn-loop.ts';
import { stopMeta } from './turn-stop.ts';
import { createTurnTokens } from './turn-tokens.ts';

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
const mark = (sparkSubagent: Record<string, unknown>) => ({ _meta: { sparkSubagent } });
const said: acp.SessionUpdate = {
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'On it' },
};
const spawned: acp.SessionUpdate = {
  sessionUpdate: 'session_info_update',
  ...mark({ event: 'spawned', id: 'a', parentId: null, name: 'Builder', task: 'Build' }),
};
const result = (kind: string): acp.SessionUpdate => ({
  sessionUpdate: 'usage_update',
  used: 1,
  size: 2,
  cost: { amount: 1, currency: 'USD' },
  _meta: { '_claude/origin': { kind } },
});
const tool = (toolCallId: string, status: acp.ToolCallStatus, meta = {}): acp.SessionUpdate => ({
  sessionUpdate: status === 'completed' ? 'tool_call_update' : 'tool_call',
  toolCallId,
  title: `Read ${toolCallId}.ts`,
  kind: 'read',
  status,
  ...meta,
});
const byChild = mark({ event: 'update', id: 'a' });

function claude() {
  const session = scriptedSession();
  const progress = createSubagentProgress({ storable: (text) => text });
  const stop = new AbortController();
  const prompts: string[] = [];
  let waitingOn = 0;
  let send: ((text: string) => Promise<SteerOutcome>) | null = null;
  const mapper = createTurnMapper('Claude', false);
  const show = (outputs: ProviderOutput[]) => {
    for (const event of outputs.flatMap((output) => progress.observe(output))) {
      if (event.type !== EventType.ACTIVITY_SNAPSHOT) continue;
      if (event.activityType !== SUBAGENTS_ACTIVITY) continue;
      waitingOn = (event.content as { waitingOn: number }).waitingOn;
    }
  };
  const ended = runPrompts({
    session: {
      prompt: (blocks) => {
        prompts.push(JSON.stringify(blocks));
        return new Promise(() => undefined);
      },
      nextUpdate: session.nextUpdate,
    },
    blocks: [{ type: 'text', text: 'Hello' }],
    followUp: {},
    folder: createAttachmentFolder(false),
    turn: {
      steering: {
        attach(sender) {
          send = sender;
          return () => undefined;
        },
      },
    } as ProviderTurn,
    signal: stop.signal,
    mapper,
    tokens: createTurnTokens(true),
    requests: createRequestLog(),
    push: show,
    see: async (update) => show(mapper.map(update)),
    background: createBackgroundWork(),
    steers: true,
    readsWhileWorking: () => true,
    steer: (steering) => steering?.attach(async () => true) ?? (() => undefined),
  });
  return {
    prompts,
    async after(...updates: acp.SessionUpdate[]) {
      for (const update of updates) session.update(update);
      await settled();
      return waitingOn;
    },
    async stops() {
      session.stop(stopMeta({ reasonReported: true, liveTools: [] }));
      await settled();
      return waitingOn;
    },
    async sendNow(text: string) {
      await send?.(text);
      await settled();
      return waitingOn;
    },
    async end() {
      stop.abort();
      await ended;
    },
  };
}

describe('what a Claude turn waits on while a sub-agent runs', () => {
  it('waits on the sub-agent, whatever it does, once the main agent ended its turn', async () => {
    const turn = claude();
    expect(await turn.after(spawned, said, result('human'))).toBe(1);
    expect(await turn.stops()).toBe(1);
    expect(await turn.after(tool('c1', 'in_progress', byChild))).toBe(1);
    expect(await turn.after(tool('c1', 'completed', byChild))).toBe(1);
    await turn.end();
  });

  it('waits on nothing in the first turn while Claude thinks between its steps', async () => {
    const turn = claude();
    expect(await turn.after(spawned)).toBe(0);
    expect(await turn.after(tool('m1', 'in_progress'), tool('m1', 'completed'))).toBe(0);
    expect(await turn.after(tool('c1', 'in_progress', byChild))).toBe(0);
    expect(await turn.after(said, result('human'))).toBe(1);
    await turn.stops();
    await turn.end();
  });

  it('waits on nothing from a message sent while Claude continues until Claude answered it', async () => {
    const turn = claude();
    await turn.after(spawned, said, result('human'));
    expect(await turn.stops()).toBe(1);
    expect(await turn.after(said)).toBe(0);
    expect(await turn.sendNow('Any news?')).toBe(0);
    expect(turn.prompts.at(-1)).toContain('Any news?');
    expect(await turn.after(result('task-notification'))).toBe(0);
    expect(await turn.after(tool('c1', 'in_progress', byChild), said)).toBe(0);
    expect(await turn.after(result('human'))).toBe(1);
    expect(await turn.stops()).toBe(1);
    await turn.end();
  });
});
