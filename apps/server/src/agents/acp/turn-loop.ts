import type * as acp from '@agentclientprotocol/sdk/unstable';
import type {
  ProviderOutput,
  ProviderTurn,
  RequestUsage,
  SteerRequests,
  TakenMessage,
} from '../../providers/provider.ts';
import { WRITE_UP_STEP } from '@spark-outpost/contracts';
import { setTimeout as delay } from 'node:timers/promises';
import {
  endsAgentCycle,
  startsForegroundWork,
  type BackgroundCount,
  type BackgroundWork,
} from './background-work.ts';
import { startsAgentCycle } from './agent-cycle.ts';
import { requestsBeforePrompt } from './cycle-requests.ts';
import { promptResponseUsage } from './prompt-usage.ts';
import { subagentMark } from './subagent-stream.ts';
import { createMainAgent, type MainAgent } from './main-agent.ts';
import { createThreadMainAgent } from './thread-status.ts';
import type { AttachmentFolder } from './attachment-files.ts';
import { followUpBlocks, TEXT_ONLY } from './conversation-prompt.ts';
import {
  createIdleInbox,
  deliveringWhenIdle,
  holdingWhileAsked,
  type IdleInbox,
} from './idle-inbox.ts';
import { nextMessage, untilFailure } from './steering.ts';
import type { TurnMapper } from './subagent-updates.ts';
import {
  finishedWork,
  LATER_WORK_MS,
  mayStartLaterWork,
  turnStop,
  type TurnStop,
} from './turn-stop.ts';
import { createPromptTaken, type PromptTaken } from './prompt-taken.ts';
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
  readsWhileWorking?: () => boolean;
  asksOpen?: () => boolean;
  steer: (steering: SteerRequests | undefined) => () => void;
  writeUpMs?: number;
  holdCeilingMs?: number;
  laterWorkMs?: number;
}

const WRITE_UP_MS = 15_000;
const NO_BACKGROUND: BackgroundCount = { agents: 0, tasks: 0, names: [] };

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

export async function runPrompts(loop: PromptLoop): Promise<TurnStop> {
  const { turn, background, steers } = loop;
  const { readsWhileWorking, asksOpen, holdCeilingMs } = loop;
  const taken = createPromptTaken();
  const requested = taken.steeringAfter(turn.steering);
  const inbox = createIdleInbox(background && !steers ? requested : undefined, {
    ...(readsWhileWorking ? { readsWhileWorking } : {}),
    ...(asksOpen ? { asksOpen } : {}),
    ...(holdCeilingMs === undefined ? {} : { ceilingMs: holdCeilingMs }),
  });
  const steering = background
    ? deliveringWhenIdle(requested, inbox)
    : holdingWhileAsked(requested, asksOpen);
  const main = background ? createMainAgent(loop.push) : createThreadMainAgent(loop.push);
  const detach = loop.steer(main.noting(steering));
  try {
    return await converse(loop, inbox, taken, main);
  } finally {
    taken.answered();
    inbox.close();
    detach();
  }
}

async function converse(
  loop: PromptLoop,
  inbox: IdleInbox,
  taken: PromptTaken,
  main: MainAgent,
): Promise<TurnStop> {
  const { session, signal, mapper, push, background } = loop;
  const aborted = abortion(signal);
  if (loop.blocks) {
    taken.sent();
    main.prompted();
  }
  let failure: Promise<never> = loop.blocks ? untilFailure(session.prompt(loop.blocks)) : never;
  let pending = readNext(session);
  let waiting = false;
  let worked = false;
  let promptedInCycle = false;
  let handedBack = false;
  let delivered: Promise<Woken> = never;
  let quiet: Promise<Woken> = never;
  let stoppedUnsent: Promise<Woken> = never;
  let quietTimer: AbortController | null = null;
  let writingUp = false;
  let stoppedAs: TurnStop = 'end_turn';
  let shown = '';
  let sleeping = false;

  const report = (count: BackgroundCount) => {
    const key = JSON.stringify(count);
    if (key === shown) return;
    shown = key;
    sleeping = count.wakesAt !== undefined;
    push([{ kind: 'background_work', ...count }]);
  };
  const sendPrompt = ({ message, receipt }: TakenMessage) => {
    const text = typeof message === 'string' ? message : message.text;
    const attachments = typeof message === 'string' ? [] : message.attachments;
    const ready = loop.folder
      .prepare(attachments, loop.followUp.support ?? TEXT_ONLY)
      .then(async (paths) => {
        await loop.turn.modeRequests?.settled();
        return signal.aborted || receipt?.prompted() === false
          ? null
          : followUpBlocks(text, { ...loop.followUp, attachments, paths });
      });
    const sent = ready.then((blocks) =>
      blocks === null
        ? undefined
        : session.prompt(blocks).catch((error: unknown) => {
            receipt?.promptFailed();
            throw error;
          }),
    );
    failure = untilFailure(sent);
    stoppedUnsent = ready.then(
      (blocks) => (blocks === null && signal.aborted ? aborted : never),
      () => never,
    );
    taken.sent();
    main.prompted();
  };
  const startWaiting = () => {
    waiting = true;
    worked = false;
    inbox.open();
    delivered = inbox.arrived().then(() => ({ kind: 'delivered' }));
    main.parked();
    if (background) report(background.count());
  };
  const startQuiet = (ms: number) => {
    const timer = new AbortController();
    quietTimer = timer;
    quiet = delay(ms, undefined, { signal: timer.signal }).then(
      (): Woken => ({ kind: 'quiet' }),
      () => never,
    );
  };
  const startWriteUp = () => {
    writingUp = true;
    push([{ kind: 'step_started', name: WRITE_UP_STEP }]);
    startQuiet(loop.writeUpMs ?? WRITE_UP_MS);
  };
  const endWriteUp = () => {
    if (!quietTimer) return;
    quietTimer.abort();
    quietTimer = null;
    quiet = never;
    if (writingUp) push([{ kind: 'step_finished', name: WRITE_UP_STEP }]);
    writingUp = false;
  };
  const stopWaiting = () => {
    waiting = false;
    inbox.close();
    delivered = never;
    if (background) report(NO_BACKGROUND);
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
      waiting ? aborted : stoppedUnsent,
    ]);
    if (woken.kind === 'aborted') {
      endWriteUp();
      return 'cancelled';
    }
    if (woken.kind === 'quiet') {
      endWriteUp();
      stopWaiting();
      if (sendStored()) continue;
      return stoppedAs;
    }
    if (woken.kind === 'delivered') {
      endWriteUp();
      stopWaiting();
      promptedInCycle = sendStored();
      continue;
    }
    pending = readNext(session);
    const { message } = woken;
    taken.answered();
    if (message.kind === 'stop') {
      const requests = loop.requests.take();
      if (promptedInCycle)
        push(
          loop.tokens.addCycle(
            requestsBeforePrompt(requests, promptResponseUsage(message.response)),
            0,
          ),
        );
      promptedInCycle = false;
      push(loop.tokens.add(message.response, mapper.takeSubagentTokens()));
      mapper.stopped(message.response._meta);
      const stop = turnStop(message.response);
      const next = await nextMessage(loop.turn, stop, signal);
      if (next) {
        sendPrompt(next);
        continue;
      }
      const ends = finishedWork(stop) && !signal.aborted;
      if (ends && sendStored()) continue;
      const busy = background?.busy() === true;
      const writesUp = ends && !busy && background !== null && handedBack;
      const laterWork = ends && !busy && !writesUp && mayStartLaterWork(message.response._meta);
      handedBack = false;
      if (!ends || !(busy || writesUp || laterWork)) return stop;
      stoppedAs = stop;
      startWaiting();
      if (writesUp) startWriteUp();
      if (laterWork) startQuiet(loop.laterWorkMs ?? LATER_WORK_MS);
      continue;
    }
    await loop.see(message.update);
    const endsWait = waiting && worked && endsAgentCycle(message.update);
    if (!endsWait) main.see(message.update);
    background?.see(message.update);
    const tasks = background?.changedTasks() ?? [];
    if (tasks.length > 0) push(tasks.map((task) => ({ kind: 'background_task', task })));
    const mark = subagentMark(message.update);
    if (mark?.event === 'ended') handedBack = true;
    if (!waiting) continue;
    const starts = startsAgentCycle(message.update) || startsForegroundWork(message.update);
    if (!mark && starts) inbox.hold(true);
    if (!worked && starts) {
      worked = true;
      background?.cycleStarted();
    }
    if (worked) endWriteUp();
    const count = background?.count();
    if (count && (count.agents + count.tasks > 0 || sleeping)) report(count);
    if (!endsWait) continue;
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
      return stoppedAs;
    }
    inbox.hold(false);
    worked = false;
    main.see(message.update);
  }
}
