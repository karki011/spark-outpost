import { friendlyStep, type BackgroundTask, type SubagentRow } from '@spark-outpost/contracts';
import { countLabel } from '../../ui/count-label.ts';
import type { CommandView } from '../commands/command-model.ts';
import { commandLine } from '../commands/command-title.ts';
import type { PromptWait } from '../prompt-wait.ts';
import type { RunStep } from '../run-projection.ts';
import { stepKind } from '../status/step-activity.ts';

export interface LeadStep {
  label: string;
  since: number | null;
  thought?: string;
  quietSince?: number;
  repeatsRow?: true;
  onSparks?: true;
  repeating?: string;
  before?: 'prompt' | 'reply';
}

export const STARTING_LABEL = 'Starting';
export const STARTING_HOLD_MS = 400;

export function agentWaitLabel(agent: string): string {
  return `Waiting for ${agent}`;
}

export interface LeadInput {
  subagents: readonly Pick<SubagentRow, 'state'>[];
  commands: readonly Pick<CommandView, 'status' | 'description' | 'command' | 'startedAt'>[];
  steps: readonly Pick<RunStep, 'name' | 'done' | 'subagent' | 'waits' | 'startedAt' | 'thought'>[];
  publishing: { since: number | null } | null;
  sparks?: readonly string[];
  outputAt?: number | null;
  writing?: boolean;
  repeating?: string | null;
  prompt?: PromptWait | null;
  starting?: boolean;
}

function liveThought(step: Pick<RunStep, 'name' | 'thought'>): { thought?: string } {
  const thought = step.thought?.trim();
  return thought && stepKind(step.name) === 'think' ? { thought } : {};
}

function quietFrom(outputAt: number | null | undefined): { quietSince?: number } {
  return outputAt === null || outputAt === undefined ? {} : { quietSince: outputAt };
}

function waitingOn(sparks: readonly string[]): string {
  if (sparks.length === 1) return `Waiting on ${sparks[0]}`;
  if (sparks.length === 2) return `Waiting on ${sparks[0]} and ${sparks[1]}`;
  return `Waiting on ${sparks.length} Sparks`;
}

function timeOf(iso: string): number | null {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? time : null;
}

export function backgroundStep(
  waitingOn: number,
  tasks: readonly Pick<BackgroundTask, 'state' | 'startedAt'>[],
): LeadStep | null {
  const running = tasks.filter((task) => task.state === 'running');
  if (running.length === 0) return null;
  const count = waitingOn > 0 ? Math.min(waitingOn, running.length) : running.length;
  return {
    label: `Waiting on ${countLabel(count, 'background task')}`,
    since: Math.min(...running.map((task) => task.startedAt)),
  };
}

function currentStep({
  subagents,
  commands,
  steps,
  publishing,
  sparks = [],
  outputAt,
  writing = false,
  prompt = null,
  starting = false,
}: LeadInput): LeadStep {
  const agents = subagents.filter((row) => row.state === 'working').length;
  if (agents > 0) {
    return {
      label: agents === 1 ? 'Running agent' : `Running ${agents} agents`,
      since: null,
      repeatsRow: true,
    };
  }
  const running = commands.findLast((command) => command.status === 'running');
  if (running) {
    return {
      label: commandLine(running, true),
      since: timeOf(running.startedAt),
      repeatsRow: true,
    };
  }
  const open = steps.findLast((step) => !step.done && !step.subagent && !step.waits);
  if (writing && !publishing && (!open || stepKind(open.name) === 'think'))
    return { label: 'Writing', since: null };
  if (open) {
    const label = friendlyStep(open.name).replaceAll('`', '').trim();
    const thinking = stepKind(open.name) === 'think';
    return {
      label: label || 'Working',
      since: open.startedAt ?? null,
      ...liveThought(open),
      ...(thinking ? quietFrom(outputAt) : {}),
    };
  }
  if (sparks.length > 0) return { label: waitingOn(sparks), since: null, onSparks: true };
  if (publishing) return { label: 'Publishing', since: publishing.since };
  if (prompt) {
    return {
      label: agentWaitLabel(prompt.agent),
      since: prompt.since,
      before: 'reply',
      ...quietFrom(outputAt),
    };
  }
  if (starting) {
    return { label: STARTING_LABEL, since: null, before: 'prompt', ...quietFrom(outputAt) };
  }
  return { label: 'Thinking', since: null, ...quietFrom(outputAt) };
}

export function leadStep(input: LeadInput): LeadStep {
  const step = currentStep(input);
  return input.repeating ? { ...step, repeating: input.repeating } : step;
}
