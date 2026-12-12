import type {
  WorkflowSchedule,
  WorkflowStep,
  WorkflowTriggers,
  WorkflowUsage,
} from '@spark-outpost/contracts';
import type { HourCycle } from '../calendar/clock-format.ts';
import { relativeTime } from '../ui/relative-time.ts';
import { SOURCE_WORDS } from './run-model.ts';
import { scheduleSummary } from './schedule-model.ts';
import { defaultTriggers, triggerLabels } from './triggers-model.ts';
import { mayDoChanged, mayDoLine, whenSummary } from './when-summary.ts';
import { listed, type SparkName } from './workflow-model.ts';

export const RECENT_RUNS_SHOWN = 5;

export interface WhenWords {
  summary: string;
  lines: string[];
}

export function whenWords(
  schedule: WorkflowSchedule | null,
  triggers: WorkflowTriggers | null,
  cycle: HourCycle,
): WhenWords {
  const switches = triggers ?? defaultTriggers();
  const scheduled = schedule?.enabled === true;
  return {
    summary: whenSummary({ schedule: { enabled: scheduled }, triggers: switches }),
    lines: [
      ...(scheduled && schedule ? [`Schedule: ${scheduleSummary(schedule, cycle)}`] : []),
      ...triggerLabels(switches).map((label) => `Trigger: ${label}`),
      ...(mayDoChanged(switches) ? [mayDoLine(switches)] : []),
    ],
  };
}

export function failureWords(step: Pick<WorkflowStep, 'onFailure'>): string {
  return step.onFailure === 'continue'
    ? 'If it fails, the workflow continues'
    : 'If it fails, the workflow stops';
}

function times(count: number): string {
  return count === 1 ? 'once' : `${count} times`;
}

export function usageWords(
  usage: WorkflowUsage | undefined,
  usedIn: readonly SparkName[],
  now: number,
): string[] {
  const nested =
    usedIn.length === 0
      ? 'No other workflow uses it.'
      : `A step of ${listed(usedIn.map((workflow) => workflow.name))}.`;
  if (!usage) return [nested];
  if (usage.total.count === 0) return [nested, 'Not run yet.'];
  const last = usage.total.lastAt ? `, last ${relativeTime(usage.total.lastAt, now)}` : '';
  const sources = usage.sources.map(
    (source) => `${SOURCE_WORDS[source.source]}: ${times(source.count)}`,
  );
  const chats =
    usage.chats.length === 0
      ? []
      : [`Ran in ${usage.chats.length === 1 ? '1 chat' : `${usage.chats.length} chats`}.`];
  return [nested, `Run ${times(usage.total.count)}${last}.`, ...sources, ...chats];
}
