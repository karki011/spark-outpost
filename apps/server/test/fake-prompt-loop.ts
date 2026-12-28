import type * as acp from '@agentclientprotocol/sdk/unstable';
import type {
  ProviderMessage,
  SteerOutcome,
  SteerReceipt,
  SteerRequests,
} from '../src/providers/provider.ts';
import type { BackgroundWork } from '../src/agents/acp/background-work.ts';
import { createRequestLog, runPrompts, type PromptLoop } from '../src/agents/acp/turn-loop.ts';
import type { TurnStop } from '../src/agents/acp/turn-stop.ts';

export type SessionMessage = Awaited<ReturnType<acp.ActiveSession['nextUpdate']>>;
type Sender = (text: ProviderMessage, receipt?: SteerReceipt) => Promise<SteerOutcome>;

export const stopped = (stopReason: acp.StopReason) =>
  ({ kind: 'stop', stopReason, response: { stopReason } }) as unknown as SessionMessage;
const update = (fields: object) =>
  ({ kind: 'update', update: fields }) as unknown as SessionMessage;
export const works = update({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text: 'Mine.' },
});
export const cycleEnds = update({
  sessionUpdate: 'session_info_update',
  _meta: { sparkV2Idle: true },
});

export interface PromptLoopHarness {
  ended: Promise<TurnStop>;
  prompts: string[];
  say(message: SessionMessage): void;
  exit(error: Error): void;
  steer(text: string, receipt?: SteerReceipt): Promise<SteerOutcome>;
  busy(value: boolean): void;
  abort(): void;
  refusePrompts(error: Error): void;
}

export function looping(steering?: SteerRequests): PromptLoopHarness {
  const prompts: string[] = [];
  const readers: { resolve: (message: SessionMessage) => void; reject: (error: Error) => void }[] =
    [];
  const said: SessionMessage[] = [];
  let sender: Sender | null = null;
  let busy = true;
  let refusal: Error | null = null;
  const stopper = new AbortController();
  const background: BackgroundWork = {
    see: () => undefined,
    cycleStarted: () => undefined,
    count: () => ({ agents: 0, tasks: busy ? 1 : 0, names: [] }),
    busy: () => busy,
    changedTasks: () => [],
  };
  const own: SteerRequests = {
    attach: (send) => {
      sender = send;
      return () => {
        sender = null;
      };
    },
  };
  const loop = {
    session: {
      prompt: async (blocks: acp.ContentBlock[]) => {
        if (refusal) throw refusal;
        prompts.push(blocks.map((block) => (block.type === 'text' ? block.text : '')).join(''));
        return {};
      },
      nextUpdate: () => {
        const ready = said.shift();
        if (ready) return Promise.resolve(ready);
        return new Promise<SessionMessage>((resolve, reject) => readers.push({ resolve, reject }));
      },
    },
    blocks: [{ type: 'text', text: 'Start' }],
    followUp: {},
    folder: { prepare: async () => ({}) },
    turn: { steering: steering ?? own },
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
      if (reader) reader.resolve(message);
      else said.push(message);
    },
    exit(error) {
      readers.shift()?.reject(error);
    },
    steer: (text, receipt) => (sender ? sender(text, receipt) : Promise.resolve(false)),
    busy(value) {
      busy = value;
    },
    abort: () => stopper.abort(),
    refusePrompts(error) {
      refusal = error;
    },
  };
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

export async function parkedOnBackgroundWork(steering?: SteerRequests): Promise<PromptLoopHarness> {
  const turn = looping(steering);
  await settle();
  turn.say(stopped('end_turn'));
  await settle();
  return turn;
}

export async function parkedInOwnCycle(steering?: SteerRequests): Promise<PromptLoopHarness> {
  const turn = await parkedOnBackgroundWork(steering);
  turn.say(works);
  await settle();
  return turn;
}
