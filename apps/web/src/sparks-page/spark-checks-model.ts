import {
  nextRuns,
  type SparkUsageWorkflow,
  type WorkflowRun,
  type WorkflowSchedule,
  type WorkflowTriggers,
} from '@spark-outpost/contracts';
import type { HourCycle } from '../calendar/clock-format.ts';
import { RUN_WORDS, latestRun } from '../crew-flows/run-model.ts';
import { scheduleProblem, whenLine } from '../crew-flows/schedule-model.ts';
import { relativeTime } from '../ui/relative-time.ts';

export interface SparkCheck {
  workflowId: string;
  name: string;
  schedule: WorkflowSchedule;
  quiet: boolean;
}

interface SavedSchedule {
  workflowId: string;
  schedule: WorkflowSchedule;
}

interface SavedTriggers {
  workflowId: string;
  triggers: Pick<WorkflowTriggers, 'quietWhenClean'>;
}

export function sparkChecks(
  workflows: readonly Pick<SparkUsageWorkflow, 'id' | 'name'>[],
  schedules: readonly SavedSchedule[],
  triggers: readonly SavedTriggers[],
): SparkCheck[] {
  const scheduleOf = new Map(schedules.map((entry) => [entry.workflowId, entry.schedule]));
  const quiet = new Set(
    triggers.filter((entry) => entry.triggers.quietWhenClean).map((entry) => entry.workflowId),
  );
  return workflows.flatMap((workflow) => {
    const schedule = scheduleOf.get(workflow.id);
    return schedule
      ? [{ workflowId: workflow.id, name: workflow.name, schedule, quiet: quiet.has(workflow.id) }]
      : [];
  });
}

export function nextCheckLine(schedule: WorkflowSchedule, now: Date, cycle: HourCycle): string {
  if (!schedule.enabled) return 'Schedule is off';
  if (scheduleProblem(schedule) !== null) return 'Schedule has a problem';
  const [next] = nextRuns(schedule, now, 1);
  return next ? `Next · ${whenLine(next, now, cycle)}` : 'No next time';
}

export type CheckTone = 'running' | 'succeeded' | 'failed' | 'quiet';

export interface CheckResult {
  word: string;
  tone: CheckTone;
  when: string;
  run: WorkflowRun;
}

function resultWord(run: WorkflowRun, quiet: boolean): [string, CheckTone] {
  if (run.status === 'running') return [RUN_WORDS.running, 'running'];
  if (run.status === 'failed') return [RUN_WORDS.failed, 'failed'];
  if (run.status !== 'succeeded') return [RUN_WORDS[run.status], 'quiet'];
  if (!quiet) return [RUN_WORDS.succeeded, 'succeeded'];
  return run.reportMessageId ? ['Found something', 'succeeded'] : ['Nothing found', 'succeeded'];
}

export function lastCheckResult(
  runs: readonly WorkflowRun[],
  quiet: boolean,
  now: number,
): CheckResult | null {
  const run = latestRun(runs);
  if (!run) return null;
  const [word, tone] = resultWord(run, quiet);
  return { word, tone, when: relativeTime(run.finishedAt ?? run.startedAt, now), run };
}
