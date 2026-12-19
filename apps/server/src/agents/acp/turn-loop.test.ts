import type * as acp from '@agentclientprotocol/sdk/unstable';
import { describe, expect, it } from 'vitest';
import type { ProviderMessage, SteerOutcome } from '../../providers/provider.ts';
import type { BackgroundWork } from './background-work.ts';
import { createRequestLog, runPrompts, type PromptLoop } from './turn-loop.ts';

type SessionMessage = Awaited<ReturnType<acp.ActiveSession['nextUpdate']>>;
type Sender = (text: ProviderMessage) => Promise<SteerOutcome>;

const stop = { kind: 'stop', stopReason: 'end_turn', response: {} } as unknown as SessionMessage;
const update = (fields: object) =>
  ({ kind: 'update', update: fields }) as unknown as SessionMessage;
const works = update({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'Mine.' },
});
const cycleEnds = update({ sessionUpdate: 'session_info_update', _meta: { sparkV2Idle: true } });

interface Harness {
  ended: Promise<acp.StopReason>;
  prompts: string[];
  say(message: SessionMessage): void;
  steer(text: string): Promise<SteerOutcome>;
  busy(value: boolean): void;
  abort(): void;
}

function looping(): Harness {
  const prompts: string[] = [];
  const readers: ((message: SessionMessage) => void)[] = [];
  const said: SessionMessage[] = [];
  let sender: Sender | null = null;
  let busy = true;
  const stopper = new AbortController();
  const background: BackgroundWork = {
    see: () => undefined,
    cycleStarted: () => undefined,
    count: () => ({ agents: 0, tasks: busy ? 1 : 0, names: [] }),
    busy: () => busy,
    changedTasks: () => [],
  };
  const loop = {
    session: {
      prompt: async (blocks: acp.ContentBlock[]) => {
        prompts.push(blocks.map((block) => (block.type === 'text' ? block.text : '')).join(''));
        return {};
      },
      nextUpdate: () => {
        const ready = said.shift();
        if (ready) return Promise.resolve(ready);
        return new Promise<SessionMessage>((resolve) => readers.push(resolve));
      },
    },
    blocks: [{ type: 'text', text: 'Start' }],
    followUp: {},
    folder: { prepare: async () => ({}) },
    turn: {
      steering: {
        attach: (send: Sender) => {
          sender = send;
          return () => {
            sender = null;
          };
        },
      },
    },
    signal: stopper.signal,
    mapper: { takeSubagentTokens: () => 0, stopped: () => undefined },
    tokens: { add: () => [], addCycle: () => [] },
    requests: createRequestLog(),
    push: () => undefined,
    see: async () => undefined,
    background,
    steers: false,
    steer: () => () => undefined,
    holdCeilingMs: 0,
  } as unknown as PromptLoop;
  return {
    ended: runPrompts(loop),
    prompts,
    say(message) {
      const reader = readers.shift();
      if (reader) reader(message);
      else said.push(message);
    },
    steer: (text) => (sender ? sender(text) : Promise.resolve(false)),
    busy(value) {
      busy = value;
    },
    abort: () => stopper.abort(),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

async function parkedInOwnCycle(): Promise<Harness> {
  const turn = looping();
  await settle();
  turn.say(stop);
  await settle();
  turn.say(works);
  await settle();
  return turn;
}

describe('a message the idle inbox accepted after the hold ceiling', () => {
  it('is prompted even when the wait ends in the same moment it was accepted', async () => {
    const turn = await parkedInOwnCycle();

    turn.busy(false);
    turn.say(cycleEnds);
    const outcome = await turn.steer('Any news?');
    await settle();

    expect(outcome).toBe('overdue');
    expect(turn.prompts).toHaveLength(2);
    expect(turn.prompts[1]).toContain('Any news?');

    turn.say(stop);
    expect(await turn.ended).toBe('end_turn');
    expect(turn.prompts).toHaveLength(2);
  });

  it('is prompted once when the wait is still open as it arrives', async () => {
    const turn = await parkedInOwnCycle();

    expect(await turn.steer('Any news?')).toBe('overdue');
    await settle();
    expect(turn.prompts).toHaveLength(2);

    turn.busy(false);
    turn.say(stop);
    expect(await turn.ended).toBe('end_turn');
    expect(turn.prompts).toHaveLength(2);
  });

  it('is refused, not stored, once the wait has closed', async () => {
    const turn = await parkedInOwnCycle();
    turn.busy(false);
    turn.say(cycleEnds);
    await settle();

    expect(await turn.steer('Too late')).toBe(false);
    expect(await turn.ended).toBe('end_turn');
    expect(turn.prompts).toHaveLength(1);
  });

  it('is not prompted after Stop', async () => {
    const turn = await parkedInOwnCycle();

    turn.abort();
    await turn.steer('Any news?');

    expect(await turn.ended).toBe('cancelled');
    expect(turn.prompts).toHaveLength(1);
  });
});
