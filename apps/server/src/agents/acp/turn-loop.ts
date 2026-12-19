import type * as acp from '@agentclientprotocol/sdk/unstable';
import type {
  ProviderMessage,
  ProviderOutput,
  ProviderTurn,
  RequestUsage,
  SteerRequests,
} from '../../providers/provider.ts';
import { WRITE_UP_STEP } from '@spark-outpost/contracts';
import { setTimeout as delay } from 'node:timers/promises';
import { endsAgentCycle, type BackgroundCount, type BackgroundWork } from './background-work.ts';
import { startsAgentCycle } from './agent-cycle.ts';
import { subagentMark } from './subagent-stream.ts';
import type { AttachmentFolder } from './attachment-files.ts';
import { followUpBlocks, TEXT_ONLY } from './conversation-prompt.ts';
import { createIdleInbox, deliveringWhenIdle, type IdleInbox } from './idle-inbox.ts';
import { nextMessage, untilFailure } from './steering.ts';
import type { TurnMapper } from './subagent-updates.ts';
import type { TurnTokens } from './turn-tokens.ts';

type SessionMessage = Awaited<ReturnType<acp.ActiveSession['nextUpdate']>>;
type FollowUpOptions = NonNullable<Parameters<typeof followUpBlocks>[1]>;

export interface RequestLog {
  see(request: RequestUsage): void;
  take(): RequestUsage[];
}

export function createRequestLog(): RequestLog {
  const requests = new Map<string, RequestUsage>();
  return {
    see(request) {
      requests.set(request.key, request);
    },
    take() {
      const taken = [...requests.values()];
      requests.clear();
      return taken;
    },
  };
}

export interface PromptLoop {
  session: Pick<acp.ActiveSession, 'prompt' | 'nextUpdate'>;
  blocks: acp.ContentBlock[] | null;
  followUp: FollowUpOptions;
  folder: AttachmentFolder;
  turn: ProviderTurn;
  signal: AbortSignal;
  mapper: TurnMapper;
  tokens: TurnTokens;
  requests: RequestLog;
  push: (outputs: ProviderOutput[]) => void;
  see: (update: acp.SessionUpdate) => Promise<void>;
  background: BackgroundWork | null;
  steers: boolean;
  steer: (steering: SteerRequests | undefined) => () => void;
  writeUpMs?: number;
  holdCeilingMs?: number;
}

const WRITE_UP_MS = 15_000;

type Woken =
  | { kind: 'message'; message: SessionMessage }
  | { kind: 'delivered' }
  | { kind: 'aborted' }
  | { kind: 'quiet' };

function abortion(signal: AbortSignal): Promise<Woken> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve({ kind: 'aborted' });
    else signal.addEventListener('abort', () => resolve({ kind: 'aborted' }), { once: true });
  });
}

const never = new Promise<never>(() => undefined);

function readNext(session: PromptLoop['session']): Promise<SessionMessage> {
  const next = session.nextUpdate();
  next.catch(() => undefined);
  return next;
}

export async function runPrompts(loop: PromptLoop): Promise<acp.StopReason> {
  const { turn, background, steers } = loop;
  const inbox = createIdleInbox(
    background && !steers ? turn.steering : undefined,
    loop.holdCeilingMs === undefined ? {} : { ceilingMs: loop.holdCeilingMs },
  );
  const steering = background ? deliveringWhenIdle(turn.steering, inbox) : turn.steering;
  const detach = loop.steer(steering);
  try {
    return await converse(loop, inbox);
  } finally {
    inbox.close();
    detach();
    for (let stored = inbox.take(); stored !== null; stored = inbox.take()) {
      await turn.steering?.handBack?.(stored);
    }
  }
}

async function converse(loop: PromptLoop, inbox: IdleInbox): Promise<acp.StopReason> {
  const { session, signal, mapper, push, background } = loop;
  const aborted = abortion(signal);
  let failure: Promise<never> = loop.blocks ? untilFailure(session.prompt(loop.blocks)) : never;
  let pending = readNext(session);
  let waiting = false;
  let worked = false;
  let handedBack = false;
  let delivered: Promise<Woken> = never;
  let quiet: Promise<Woken> = never;
  let writeUpTimer: AbortController | null = null;
  let shown = '';
  let sleeping = false;

  const report = (count: BackgroundCount) => {
    const key = JSON.stringify(count);
    if (key === shown) return;
    shown = key;
    sleeping = count.wakesAt !== undefined;
    push([{ kind: 'background_work', ...count }]);
  };
  const sendPrompt = (message: ProviderMessage) => {
    const text = typeof message === 'string' ? message : message.text;
    const attachments = typeof message === 'string' ? [] : message.attachments;
    const sent = loop.folder
      .prepare(attachments, loop.followUp.support ?? TEXT_ONLY)
      .then((paths) =>
        signal.aborted
          ? undefined
          : session.prompt(followUpBlocks(text, { ...loop.followUp, attachments, paths })),
      );
    failure = untilFailure(sent);
  };
  const startWaiting = () => {
    waiting = true;
    worked = false;
    inbox.open();
    delivered = inbox.arrived().then(() => ({ kind: 'delivered' }));
    if (background) report(background.count());
  };
  const startWriteUp = () => {
    const timer = new AbortController();
    writeUpTimer = timer;
    push([{ kind: 'step_started', name: WRITE_UP_STEP }]);
    quiet = delay(loop.writeUpMs ?? WRITE_UP_MS, undefined, { signal: timer.signal }).then(
      (): Woken => ({ kind: 'quiet' }),
      () => never,
    );
  };
  const endWriteUp = () => {
    if (!writeUpTimer) return;
    writeUpTimer.abort();
    writeUpTimer = null;
    quiet = never;
    push([{ kind: 'step_finished', name: WRITE_UP_STEP }]);
  };
  const stopWaiting = () => {
    waiting = false;
    inbox.close();
    delivered = never;
    report({ agents: 0, tasks: 0, names: [] });
  };

  const sendStored = () => {
    const stored = inbox.take();
    if (stored) sendPrompt(stored);
    return stored !== null;
  };

  if (!loop.blocks) startWaiting();
  for (;;) {
    const woken = await Promise.race([
      pending.then((message): Woken => ({ kind: 'message', message })),
      failure,
      delivered,
      quiet,
      waiting ? aborted : never,
    ]);
    if (woken.kind === 'aborted') {
      endWriteUp();
      return 'cancelled';
    }
    if (woken.kind === 'quiet') {
      endWriteUp();
      stopWaiting();
      if (sendStored()) continue;
      return 'end_turn';
    }
    if (woken.kind === 'delivered') {
      endWriteUp();
      stopWaiting();
      sendStored();
      continue;
    }
    pending = readNext(session);
    const { message } = woken;
    if (message.kind === 'stop') {
      push(loop.tokens.add(message.response, mapper.takeSubagentTokens()));
      loop.requests.take();
      mapper.stopped(message.response._meta);
      const next = await nextMessage(loop.turn, message.stopReason, signal);
      if (next) {
        sendPrompt(next);
        continue;
      }
      const ends = message.stopReason === 'end_turn' && !signal.aborted;
      if (ends && sendStored()) continue;
      const busy = background?.busy() === true;
      const writesUp = ends && !busy && background !== null && handedBack;
      handedBack = false;
      if (!ends || !(busy || writesUp)) return message.stopReason;
      startWaiting();
      if (writesUp) startWriteUp();
      continue;
    }
    await loop.see(message.update);
    background?.see(message.update);
    const tasks = background?.changedTasks() ?? [];
    if (tasks.length > 0) push(tasks.map((task) => ({ kind: 'background_task', task })));
    const mark = subagentMark(message.update);
    if (mark?.event === 'ended') handedBack = true;
    if (!waiting) continue;
    if (!mark && startsAgentCycle(message.update)) inbox.hold(true);
    if (!worked && startsAgentCycle(message.update)) {
      worked = true;
      background?.cycleStarted();
    }
    if (worked) endWriteUp();
    const count = background?.count();
    if (count && (count.agents + count.tasks > 0 || sleeping)) report(count);
    if (!worked || !endsAgentCycle(message.update)) continue;
    push(loop.tokens.addCycle(loop.requests.take(), mapper.takeSubagentTokens()));
    const next = await nextMessage(loop.turn, 'end_turn', signal);
    if (next) {
      endWriteUp();
      stopWaiting();
      sendPrompt(next);
      continue;
    }
    if (!background?.busy()) {
      stopWaiting();
      if (sendStored()) continue;
      return 'end_turn';
    }
    inbox.hold(false);
    worked = false;
  }
}
