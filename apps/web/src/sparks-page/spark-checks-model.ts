import {
  nextRuns,
  type SparkUsageWorkflow,
  type WorkflowRun,
  type WorkflowRunSource,
  type WorkflowSchedule,
  type WorkflowTriggers,
} from '@spark-outpost/contracts';
import type { HourCycle } from '../calendar/clock-format.ts';
import { RUN_WORDS } from '../crew-flows/run-model.ts';
import { scheduleProblem, whenLine } from '../crew-flows/schedule-model.ts';
import { relativeTime } from '../ui/relative-time.ts';

export interface SparkCheck {
  workflowId: string;
  name: string;
  schedule: WorkflowSchedule;
  quiet: boolean | null;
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
  triggers: readonly SavedTriggers[] | null,
): SparkCheck[] {
  const scheduleOf = new Map(schedules.map((entry) => [entry.workflowId, entry.schedule]));
  const quiet = triggers
    ? new Set(
        triggers.filter((entry) => entry.triggers.quietWhenClean).map((entry) => entry.workflowId),
      )
    : null;
  return workflows.flatMap((workflow) => {
    const schedule = scheduleOf.get(workflow.id);
    if (!schedule) return [];
    const name = workflow.name;
    return [{ workflowId: workflow.id, name, schedule, quiet: quiet?.has(workflow.id) ?? null }];
  });
}

export function nextCheckLine(schedule: WorkflowSchedule, now: Date, cycle: HourCycle): string {
  if (!schedule.enabled) return 'Schedule is off';
  if (scheduleProblem(schedule) !== null) return 'Schedule has a problem';
  const [next] = nextRuns(schedule, now, 1);
  return next ? `Next · ${whenLine(next, now, cycle)}` : 'No next time';
}

export type CheckTone = 'running' | 'succeeded' | 'failed' | 'found' | 'quiet';

export interface CheckResult {
  word: string;
  tone: CheckTone;
  when: string;
  run: WorkflowRun;
}

const CHECK_SOURCES: ReadonlySet<WorkflowRunSource> = new Set(['schedule', 'catch_up', 'manual']);

function checkRuns(runs: readonly WorkflowRun[]): WorkflowRun[] {
  return runs.filter((run) => run.kind === 'run' && CHECK_SOURCES.has(run.source));
}

export function checkIsRunning(runs: readonly WorkflowRun[]): boolean {
  return checkRuns(runs).some((run) => run.status === 'running');
}

function resultWord(run: WorkflowRun, quiet: boolean | null): [string, CheckTone] {
  if (run.status === 'running') return [RUN_WORDS.running, 'running'];
  if (run.status === 'failed') return [RUN_WORDS.failed, 'failed'];
  if (run.status !== 'succeeded') return [RUN_WORDS[run.status], 'quiet'];
  if (quiet !== true) return [RUN_WORDS.succeeded, 'succeeded'];
  return run.reportMessageId ? ['Found something', 'found'] : ['Nothing found', 'succeeded'];
}

export function lastCheckResult(
  runs: readonly WorkflowRun[],
  quiet: boolean | null,
  now: number,
): CheckResult | null {
  const [run] = checkRuns(runs);
  if (!run) return null;
  const [word, tone] = resultWord(run, quiet);
  return { word, tone, when: relativeTime(run.finishedAt ?? run.startedAt, now), run };
}
