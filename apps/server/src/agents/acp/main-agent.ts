import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable';
import type { ProviderOutput, SteerRequests } from '../../providers/provider.ts';
import { STEER_FOLLOW_MS } from '../../providers/steer-limits.ts';
import { cycleOrigin, endsAgentCycle, startsForegroundWork } from './background-work.ts';
import { subagentMark } from './subagent-stream.ts';

export interface MainAgent {
  prompted(): void;
  see(update: SessionUpdate): void;
  parked(): void;
  noting(steering: SteerRequests | undefined): SteerRequests | undefined;
  dispose(): void;
}

const MAIN_STARTS = new Set<SessionUpdate['sessionUpdate']>([
  'agent_message_chunk',
  'agent_thought_chunk',
  'tool_call',
]);

function startsMainWork(update: SessionUpdate): boolean {
  const mark = subagentMark(update);
  if (mark) return mark.event === 'task' && mark.turn === true && !mark.ended;
  return MAIN_STARTS.has(update.sessionUpdate) || startsForegroundWork(update);
}

function endsMainWork(update: SessionUpdate): boolean {
  if (!endsAgentCycle(update)) return false;
  return update.sessionUpdate !== 'usage_update' || Boolean(update.cost);
}

function answersPrompt(update: SessionUpdate): boolean {
  if (update.sessionUpdate !== 'usage_update') return false;
  const origin = cycleOrigin(update);
  return origin === null || origin === 'human';
}

export function createMainAgent(
  push: (outputs: ProviderOutput[]) => void,
  followMs = STEER_FOLLOW_MS,
): MainAgent {
  let working: boolean | null = null;
  let isParked = true;
  let promptOpen = false;
  let steered = false;
  let following: ReturnType<typeof setTimeout> | undefined;

  const report = (next: boolean) => {
    clearTimeout(following);
    if (next === working) return;
    working = next;
    push([{ kind: 'main_agent', working }]);
  };
  const tookSteer = () => {
    if (isParked) return;
    steered = true;
    report(true);
  };

  return {
    prompted() {
      isParked = false;
      promptOpen = true;
      report(true);
    },
    see(update) {
      if (startsMainWork(update)) return report(true);
      if (!endsMainWork(update)) return;
      if (promptOpen && !answersPrompt(update)) return;
      promptOpen = false;
      if (!steered) return report(false);
      steered = false;
      clearTimeout(following);
      following = setTimeout(() => report(false), followMs);
    },
    parked() {
      isParked = true;
      promptOpen = false;
      steered = false;
      report(false);
    },
    noting(steering) {
      if (!steering) return undefined;
      return {
        attach: (send) =>
          steering.attach(async (message, receipt) => {
            const outcome = await send(message, receipt);
            if (outcome === true) tookSteer();
            return outcome;
          }),
        cannotSteer: () => steering.cannotSteer?.(),
      };
    },
    dispose: () => clearTimeout(following),
  };
}
