import './workflow-editor.css';
import './workflow-agent.css';
import './run-view.css';
import './workflow-view.css';
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import {
  workflowStages,
  type Workflow,
  type WorkflowRun,
  type WorkflowSchedule,
  type WorkflowTriggers,
  type WorkflowUsage,
} from '@spark-outpost/contracts';
import { hourCycle } from '../desktop/hour-cycle.ts';
import { BackIcon, ResumeIcon, WarnIcon } from '../ui/icons.tsx';
import { openRunHistory } from '../sparks-page/sparks-route.ts';
import { runWhen, sourceLine } from './run-model.ts';
import { RunState } from './RunState.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { SparkDot } from './StagePreview.tsx';
import { StepAgentBadge } from './StepAgentBadge.tsx';
import { useWorkflowSchedule } from './use-schedule.ts';
import { useWorkflowTriggers } from './use-triggers.ts';
import { useOtherWorkflows } from './use-other-workflows.ts';
import { MissingAgents } from './WorkflowAgentRow.tsx';
import { useNow, useWorkflowRuns } from './use-workflow-runs.ts';
import { useStartWorkflowRun, useWorkflowUsage } from './use-workflows.ts';
import { afterLabel, stepLabels, type SparkName } from './workflow-model.ts';
import { failureWords, RECENT_RUNS_SHOWN, usageWords, whenWords } from './workflow-view-model.ts';

const FlowGraph = lazy(() => import('./FlowGraph.tsx'));

interface WorkflowViewProps {
  workflow: Workflow;
  problems: number;
  sparks: readonly CrewSpark[];
  sparkById: ReadonlyMap<string, CrewSpark>;
  onBack: () => void;
  onEdit: () => void;
  onOpenRun: (run: WorkflowRun) => void;
}

interface WorkflowViewBodyProps extends WorkflowViewProps {
  schedule: WorkflowSchedule | null;
  triggers: WorkflowTriggers | null;
  usage: WorkflowUsage | undefined;
  usedIn: readonly SparkName[];
  otherNames: readonly SparkName[];
  runs: readonly WorkflowRun[] | undefined;
  running: boolean;
  runError: string | null;
  now: number;
  onRun: () => void;
}

function count(total: number, word: string): string {
  return `${total} ${word}${total === 1 ? '' : 's'}`;
}

export function WorkflowViewBody(props: WorkflowViewBodyProps) {
  const { workflow, sparks, sparkById, onBack } = props;
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
  }, []);
  const labels = useMemo(
    () => stepLabels(workflow.steps, sparks, props.otherNames),
    [workflow.steps, sparks, props.otherNames],
  );
  const when = whenWords(props.schedule, props.triggers, hourCycle());
  const stages = workflowStages(workflow.steps).length;
  const blocked = props.problems > 0;
  const recent = (props.runs ?? []).slice(0, RECENT_RUNS_SHOWN);

  return (
    <section
      className="wf-editor wf-view"
      aria-label={`Workflow ${workflow.name}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onBack();
      }}
    >
      <header className="wf-bar">
        <button ref={back} type="button" className="btn ghost sm" onClick={onBack}>
          <BackIcon />
          Workflows
        </button>
        <h2 className="wf-run-title">{workflow.name}</h2>
        <span className="wf-tag">
          {count(workflow.steps.length, 'step')} · {count(stages, 'stage')}
        </span>
        <span className="wf-bar-acts">
          <button type="button" className="btn line sm" onClick={props.onEdit}>
            Edit
          </button>
          <button
            type="button"
            className="btn primary sm"
            disabled={blocked || props.running}
            title={blocked ? 'Fix its problems in the editor first' : undefined}
            onClick={props.onRun}
          >
            <ResumeIcon />
            Run
          </button>
        </span>
      </header>
      <p className="wf-view-about">{when.summary}</p>
      {blocked && (
        <p className="wf-problem" role="status">
          <WarnIcon />
          <span>
            <b>{count(props.problems, 'problem')}</b> · Open the editor to see and fix{' '}
            {props.problems === 1 ? 'it' : 'them'}.
          </span>
        </p>
      )}
      <MissingAgents agents={[workflow.agent, ...workflow.steps.map((step) => step.agent)]} />
      {props.runError !== null && (
        <p className="wf-problem wf-error" role="alert">
          <WarnIcon />
          <span>
            <b>Couldn’t run</b> · {props.runError}
          </span>
        </p>
      )}
      <div className="wf-body">
        <div className="wf-canvas">
          <Suspense fallback={null}>
            <FlowGraph
              steps={workflow.steps}
              labels={labels}
              sparks={sparkById}
              label={`Steps of ${workflow.name}`}
            />
          </Suspense>
        </div>
        <div className="wf-col wf-col-right">
          <h3>When it runs</h3>
          {when.lines.length === 0 ? (
            <p className="wf-hint">Only when you start it. It has no schedule and no triggers.</p>
          ) : (
            <ul className="wf-view-lines" aria-label="When it runs">
              {when.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <h3>Steps</h3>
          <ol className="wf-view-steps" aria-label="Steps">
            {workflow.steps.map((step) => (
              <li key={step.id}>
                <SparkDot
                  spark={sparkById.get(step.sparkId ?? '')}
                  workflow={step.workflowId !== undefined}
                  size={24}
                />
                <span className="wf-view-step">
                  <b>{labels.get(step.id) ?? step.id}</b>
                  <small>
                    {afterLabel(workflow.steps, step.id, labels)} · {failureWords(step)}
                  </small>
                  <StepAgentBadge
                    spark={sparkById.get(step.sparkId ?? '')}
                    workflowAgent={workflow.agent}
                    agent={step.agent}
                    nested={step.workflowId !== undefined}
                  />
                  {step.prompt.trim() === '' ? (
                    <small>No extra instructions</small>
                  ) : (
                    <span className="wf-view-prompt">{step.prompt}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <h3>Where it is used</h3>
          <ul className="wf-view-lines" aria-label="Where it is used">
            {usageWords(props.usage, props.usedIn, props.now).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="wf-history-heading">
            <h3>Recent runs</h3>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => openRunHistory({ workflowId: workflow.id })}
            >
              View history
            </button>
          </div>
          {props.runs !== undefined && recent.length === 0 && (
            <p className="wf-hint">Not run yet. Runs show here, newest first.</p>
          )}
          <ul className="wf-runs-list" aria-label="Recent runs">
            {recent.map((run) => (
              <li key={run.id}>
                <button
                  type="button"
                  className="wf-runs-row"
                  aria-label={`Open the run from ${runWhen(run)}`}
                  onClick={() => props.onOpenRun(run)}
                >
                  <span className="wf-runs-when">{runWhen(run)}</span>
                  <span className="wf-runs-note">{sourceLine(run)}</span>
                  <RunState status={run.status} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function WorkflowView(props: WorkflowViewProps) {
  const { id } = props.workflow;
  const schedule = useWorkflowSchedule(id, true);
  const triggers = useWorkflowTriggers(id, true);
  const usage = useWorkflowUsage(id);
  const runs = useWorkflowRuns(id);
  const others = useOtherWorkflows(id);
  const run = useStartWorkflowRun();
  const now = useNow(false);
  return (
    <WorkflowViewBody
      {...props}
      schedule={schedule.data?.schedule ?? null}
      triggers={triggers.data?.triggers ?? null}
      usage={usage.data}
      usedIn={others.usedIn}
      otherNames={others.names}
      runs={runs.data}
      running={run.isPending}
      runError={run.error?.message ?? null}
      now={now}
      onRun={() => run.mutate({ id }, { onSuccess: props.onOpenRun })}
    />
  );
}
