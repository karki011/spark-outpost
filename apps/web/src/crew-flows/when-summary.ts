import type { ExpandedStep } from '@spark-outpost/contracts';
import { ownSource, runStepAgent, sourceWords } from './agent-choice.ts';
import type { CrewSpark } from './spark-lookup.ts';
import type { ScheduleDraft, TriggersDraft } from './workflow-draft.ts';
import { listed } from './workflow-model.ts';

export type StartKey =
  'schedule' | 'chatStarted' | 'turnChanged' | 'commit' | 'pullRequest' | 'beforePublish';

export const START_ORDER: readonly StartKey[] = [
  'schedule',
  'chatStarted',
  'turnChanged',
  'commit',
  'pullRequest',
  'beforePublish',
];

const START_SHORT: Record<StartKey, string> = {
  schedule: 'schedule',
  chatStarted: 'chat starts',
  turnChanged: 'turn changes files',
  commit: 'new commit',
  pullRequest: 'pull request',
  beforePublish: 'before publish',
};

const START_WORDS: Record<StartKey, string> = {
  schedule: 'on a schedule',
  chatStarted: 'when a chat starts',
  turnChanged: 'when a turn changes files',
  commit: 'on a new commit',
  pullRequest: 'when a pull request opens or updates',
  beforePublish: 'before publish',
};

export interface WhenState {
  schedule: Pick<ScheduleDraft, 'enabled'>;
  triggers: Pick<
    TriggersDraft,
    | 'chatStarted'
    | 'turnChanged'
    | 'commit'
    | 'pullRequest'
    | 'beforePublish'
    | 'edits'
    | 'updateBase'
    | 'quietWhenClean'
  >;
}

export function startIsOn(state: WhenState, key: StartKey): boolean {
  return key === 'schedule' ? state.schedule.enabled : state.triggers[key];
}

export function foldedStartsLine(keys: readonly StartKey[], state: WhenState): string {
  const names = keys.map((key) => START_SHORT[key]);
  const first = names.join(', ');
  const label = first.charAt(0).toUpperCase() + first.slice(1);
  const on = keys.filter((key) => startIsOn(state, key)).length;
  return `${label} · ${on === 0 ? 'all off' : `${on} on`}`;
}

const MAY_DO: readonly [keyof WhenState['triggers'], string][] = [
  ['edits', 'Triggered and scheduled runs may change files'],
  ['updateBase', 'Steps may update the branch from its base'],
  ['quietWhenClean', 'The chat hears only about findings'],
];

export function mayDoLine(triggers: WhenState['triggers']): string {
  const on = MAY_DO.filter(([key]) => triggers[key]).map(([, words]) => words);
  return on.length === 0 ? 'Read and report' : on.join(' · ');
}

export function mayDoChanged(triggers: WhenState['triggers']): boolean {
  return MAY_DO.some(([key]) => triggers[key]);
}

export function whenSummary(state: WhenState): string {
  const others = START_ORDER.filter((key) => startIsOn(state, key)).map((key) => START_WORDS[key]);
  const when = `Runs when you start it${others.length > 0 ? `, and ${listed(others)}` : ''}.`;
  const writes = state.triggers.edits || state.triggers.updateBase;
  return `${when} ${writes ? 'Some steps may change files.' : 'Every step reads and reports.'}`;
}

type RunStep = Pick<ExpandedStep, 'id' | 'sparkId' | 'agents'>;

function ownWords(step: RunStep, sparkById: ReadonlyMap<string, CrewSpark>, label: string) {
  const spark = sparkById.get(step.sparkId);
  if (!spark) return `${label} (Missing Spark)`;
  const resolved = runStepAgent(spark, step.agents);
  return ownSource(resolved) === 'inherited' ? null : `${label} (${sourceWords(resolved)})`;
}

export function agentsLine(
  steps: readonly RunStep[],
  sparkById: ReadonlyMap<string, CrewSpark>,
  labels: ReadonlyMap<string, string> = new Map(),
): { line: string; differs: boolean } {
  if (steps.length === 0) return { line: 'No steps yet', differs: false };
  const own = steps.flatMap((step) => {
    const label = labels.get(step.id) ?? sparkById.get(step.sparkId)?.name ?? step.id;
    const words = ownWords(step, sparkById, label);
    return words ? [words] : [];
  });
  if (own.length > 0) {
    return {
      line: `Steps not on the chat’s settings: ${listed([...new Set(own)])}`,
      differs: true,
    };
  }
  const line =
    steps.length === 1
      ? 'The step uses the chat’s agent, model and mode'
      : `All ${steps.length} steps use the chat’s agent, model and mode`;
  return { line, differs: false };
}
