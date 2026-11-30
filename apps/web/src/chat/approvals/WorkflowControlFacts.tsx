import {
  DELEGATION_TIER_LABELS,
  type SparkAssignment,
  type WorkflowControlAction,
  type WorkflowTriggers,
} from '@spark-outpost/contracts';
import { scheduleSummary } from '../../crew-flows/schedule-model.ts';
import { hourCycle } from '../../desktop/hour-cycle.ts';

type CardTriggers = Omit<WorkflowTriggers, 'updateBase'>;

const TRIGGER_WORDS: [keyof CardTriggers, string][] = [
  ['chatStarted', 'a chat starts'],
  ['turnChanged', 'a turn changes files'],
  ['beforePublish', 'before publish'],
  ['commit', 'a new commit'],
  ['pullRequest', 'a pull request'],
];

function triggersText(triggers: CardTriggers): string {
  const on = TRIGGER_WORDS.filter(([key]) => triggers[key] === true).map(([, words]) => words);
  return on.length > 0 ? `On ${on.join(', ')}` : 'No triggers';
}

function triggerRights(triggers: CardTriggers): string {
  const edits = triggers.edits ? 'Runs may change files' : 'Runs only read';
  return triggers.holdOnFindings ? `${edits}; findings hold the publish` : edits;
}

function change(before: string | null, after: string): string {
  return before === null || before === after ? after : `${before} → ${after}`;
}

function assignmentText(assignment: SparkAssignment): string {
  const tier = assignment.tier ? DELEGATION_TIER_LABELS[assignment.tier] : null;
  const choice = [tier, assignment.model].filter(Boolean).join(', else ');
  const effort = assignment.effort ? `, ${assignment.effort} effort` : '';
  return `${assignment.name}: ${choice}${effort}`;
}

export function WorkflowControlFacts({ action }: { action: WorkflowControlAction }) {
  return (
    <dl className="sac-facts">
      <dt>{action.op === 'spark' ? 'Spark' : 'Workflow'}</dt>
      <dd>{action.name}</dd>
      {action.op === 'spark' && (
        <>
          <dt>Where</dt>
          <dd>Beside this chat; the reply comes back here</dd>
        </>
      )}
      {action.op === 'run' && (
        <>
          <dt>Where</dt>
          <dd>A new chat{action.project ? ` in ${action.project.name}` : ''}</dd>
        </>
      )}
      {action.assignments && action.assignments.length > 0 && (
        <>
          <dt>Models</dt>
          <dd>{action.assignments.map(assignmentText).join('; ')}</dd>
        </>
      )}
      {action.message && (
        <>
          <dt>{action.op === 'spark' ? 'Job' : 'Message'}</dt>
          <dd>{action.message}</dd>
        </>
      )}
      {action.schedule && (
        <>
          <dt>Schedule</dt>
          <dd>
            {change(
              action.scheduleBefore ? scheduleSummary(action.scheduleBefore, hourCycle()) : 'None',
              scheduleSummary(action.schedule, hourCycle()),
            )}
          </dd>
        </>
      )}
      {action.triggers && (
        <>
          <dt>Triggers</dt>
          <dd>
            {change(
              action.triggersBefore ? triggersText(action.triggersBefore) : null,
              triggersText(action.triggers),
            )}
          </dd>
          <dt>Runs</dt>
          <dd>
            {change(
              action.triggersBefore ? triggerRights(action.triggersBefore) : null,
              triggerRights(action.triggers),
            )}
          </dd>
        </>
      )}
    </dl>
  );
}
