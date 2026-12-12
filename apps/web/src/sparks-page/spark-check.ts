import { WORKFLOW_NAME_MAX, crewSlug, type WorkflowStep } from '@spark-outpost/contracts';
import {
  baselineOf,
  draftProblems,
  problemOf,
  type DraftBaseline,
  type ScheduleDraft,
  type WorkflowDraft,
} from '../crew-flows/workflow-draft.ts';
import { workflowId } from '../crew-flows/workflow-model.ts';

const NAME_SUFFIX = ' check';
export const DUTY_PROBLEM = 'Say what to check.';

export interface SavedWorkflowName {
  id: string;
  name: string;
}

export interface CheckForm {
  duty: string;
  schedule: ScheduleDraft;
  projectId: string | null;
}

export interface CheckProblems {
  duty: string | null;
  every: string | null;
  hours: string | null;
}

function nameKey(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

export function checkName(sparkName: string, saved: readonly SavedWorkflowName[]): string {
  const taken = new Set(saved.map((flow) => nameKey(flow.name)));
  const named = (extra: string) => {
    const room = WORKFLOW_NAME_MAX - NAME_SUFFIX.length - extra.length;
    return `${sparkName.trim().slice(0, room).trimEnd()}${NAME_SUFFIX}${extra}`;
  };
  if (!taken.has(nameKey(named('')))) return named('');
  for (let count = 2; ; count += 1) {
    const candidate = named(` ${count}`);
    if (!taken.has(nameKey(candidate))) return candidate;
  }
}

export function checkWorkflowId(name: string, saved: readonly SavedWorkflowName[]): string {
  return workflowId(
    name,
    saved.map((flow) => flow.id),
  );
}

export function checkBaseline(today: Date): DraftBaseline {
  return baselineOf(null, null, null, today);
}

export function blankCheckForm(baseline: DraftBaseline): CheckForm {
  return {
    duty: '',
    schedule: {
      ...baseline.schedule,
      enabled: true,
      every: '',
      unit: 'hours',
      from: '00:00',
      to: null,
      missed: 'skip',
    },
    projectId: null,
  };
}

export function checkDraft(
  spark: { id: string; name: string },
  form: CheckForm,
  name: string,
  baseline: DraftBaseline,
): WorkflowDraft {
  const step: WorkflowStep = {
    id: crewSlug(spark.name),
    sparkId: spark.id,
    prompt: form.duty.trim(),
    dependsOn: [],
    join: 'all',
    onFailure: 'stop',
  };
  return {
    name,
    steps: [step],
    schedule: {
      ...form.schedule,
      enabled: true,
      missed: 'skip',
      message: '',
      projectId: form.projectId,
    },
    triggers: { ...baseline.triggers, quietWhenClean: true, projectId: form.projectId },
  };
}

export function checkProblems(draft: WorkflowDraft): CheckProblems {
  const problems = draftProblems(draft, 0);
  return {
    duty: draft.steps[0]?.prompt ? null : DUTY_PROBLEM,
    every: problemOf(problems, 'every'),
    hours: problemOf(problems, 'hours'),
  };
}

export function hasProblem(problems: CheckProblems): boolean {
  return problems.duty !== null || problems.every !== null || problems.hours !== null;
}
