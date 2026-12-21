import './workflow-editor.css';
import './run-view.css';
import './run-log.css';
import { GraphWait } from './WorkflowWait.tsx';
import { saveResponse } from '../ui/save-response.ts';
import { runMetadata, type RunLogRow, KIND_WORDS } from './run-log-model.ts';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { WorkflowRun } from '@spark-outpost/contracts';
import { requestChat } from '../app/chat-request.ts';
import { agentAnchor, approvalAnchor } from '../crew/conversation-crew.ts';
import { JUMP_TRIES, scrollToAnchor } from '../crew/scroll-to-anchor.ts';
import { BackIcon, InfoIcon, WarnIcon, XIcon } from '../ui/icons.tsx';
import {
  sourceLine,
  finishedEdges,
  isLive,
  outcomeText,
  passedTo,
  runWhen,
  statusParts,
  stepStates,
  waitingApproval,
} from './run-model.ts';
import { RunState } from './RunState.tsx';
import { RunStepList } from './RunStepList.tsx';
import { StepEvidence } from './StepEvidence.tsx';
import { RunStepPanel } from './RunStepPanel.tsx';
import type { CrewSpark } from './spark-lookup.ts';
import { useNow, useRunChat, useStopWorkflowRun, useWorkflowRun } from './use-workflow-runs.ts';
import { useOtherWorkflows } from './use-other-workflows.ts';
import { useWorkflow } from './use-workflows.ts';
import { namesInside, stepLabels } from './workflow-model.ts';
import { revealStep } from '../chat/workflow-card/reveal-steps.ts';

const FlowGraph = lazy(() => import('./FlowGraph.tsx'));

interface RunViewProps {
  runId: string;
  seed?: WorkflowRun;
  record?: RunLogRow;
  sparks: readonly CrewSpark[];
  sparkById: ReadonlyMap<string, CrewSpark>;
  backLabel: string;
  onBack: () => void;
}

function followed(run: WorkflowRun): string | null {
  const running = run.steps.find((step) => step.state === 'running');
  return running?.stepId ?? run.stoppedBy ?? run.steps[0]?.stepId ?? null;
}

function Loaded({
  run,
  record,
  sparks,
  sparkById,
  backLabel,
  onBack,
}: Omit<RunViewProps, 'runId' | 'seed'> & { run: WorkflowRun }) {
  const [picked, setPicked] = useState<string | null>(null);
  const live = isLive(run);
  const now = useNow(live);
  const stop = useStopWorkflowRun();
  const inChat = run.conversationId !== null && run.kind === 'run';
  const chat = useRunChat(inChat ? run.conversationId : null);

  const graphSteps = useMemo(
    () =>
      run.steps.map((step) => ({
        id: step.stepId,
        sparkId: step.sparkId,
        dependsOn: step.dependsOn,
      })),
    [run.steps],
  );
  const nested = graphSteps.some((step) => step.id.includes('.'));
  const file = useWorkflow(nested ? run.workflowId : null);
  const others = useOtherWorkflows(run.workflowId);
  const labels = useMemo(
    () => stepLabels(graphSteps, sparks, [], namesInside(file.data?.workflow ?? null, others.find)),
    [graphSteps, sparks, file.data, others],
  );
  const states = useMemo(() => stepStates(run.steps), [run.steps]);
  const finished = useMemo(() => finishedEdges(run.steps), [run.steps]);
  const approvals = chat.data?.approvals;
  const asking = useMemo(() => {
    const cards = new Map<string, string>();
    for (const step of run.steps) {
      const card = waitingApproval(step, approvals ?? []);
      if (card) cards.set(step.stepId, card);
    }
    return cards;
  }, [run.steps, approvals]);
  const askingIds = useMemo(() => new Set(asking.keys()), [asking]);

  const selectedId = picked ?? followed(run);
  const selected = run.steps.find((step) => step.stepId === selectedId) ?? null;
  const members = (run.runId && chat.data?.orchestrations?.[run.runId]?.crew) || [];
  const outcome = outcomeText(run, labels);
  const [done, ...numbers] = statusParts(run, now);
  const openChat = (anchor: string | null) => {
    if (run.conversationId === null) return;
    requestChat(run.conversationId);
    if (anchor) scrollToAnchor(anchor, JUMP_TRIES);
  };

  return (
    <section className="wf-editor wf-run" aria-label={`Run of ${run.workflowName}`}>
      <header className="wf-bar">
        <button type="button" className="btn ghost sm" onClick={onBack}>
          <BackIcon />
          {backLabel}
        </button>
        <h2 className="wf-run-title">{run.workflowName}</h2>
        <span className="wf-tag">
          {sourceLine(run)} · {runWhen(run)}
        </span>
        <span className="wf-bar-acts">
          {inChat && (
            <button type="button" className="btn line sm" onClick={() => openChat(null)}>
              Open chat
            </button>
          )}
          {live && (
            <button
              type="button"
              className="btn line sm"
              disabled={stop.isPending || stop.isSuccess}
              onClick={() => stop.mutate(run.id)}
            >
              <XIcon />
              {stop.isPending || stop.isSuccess ? 'Stopping…' : 'Stop'}
            </button>
          )}
        </span>
      </header>
      <div className="wf-run-status">
        <span className="wf-run-live" role="status">
          <RunState status={run.status} usageWaitUntil={run.usageWaitUntil} />
          <span>{done}</span>
          {askingIds.size > 0 && <span>{askingIds.size} waiting for your answer</span>}
        </span>
        {numbers.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </div>
      {stop.error && (
        <p className="wf-problem wf-error" role="alert">
          <WarnIcon />
          <span>
            <b>Couldn’t stop</b> · {stop.error.message}
          </span>
        </p>
      )}
      {outcome && (
        <p className="wf-run-outcome" data-state={run.status} role="status">
          {run.status === 'failed' ? <WarnIcon /> : <InfoIcon />}
          <span>{outcome}</span>
        </p>
      )}
      {record && (
        <details className="wf-run-record">
          <summary>
            {[
              run.kind === 'run' ? 'Run details' : KIND_WORDS[run.kind],
              record.projectName,
              record.branch,
              inChat ? record.chatTitle : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </summary>
          <dl className="wf-run-facts">
            <dt>Run ID</dt>
            <dd>{run.id}</dd>
            {record.definitionHash && (
              <>
                <dt>Definition SHA-256</dt>
                <dd>{record.definitionHash}</dd>
              </>
            )}
            <dt>Started</dt>
            <dd>{new Date(run.startedAt).toLocaleString()}</dd>
            {run.finishedAt && (
              <>
                <dt>Finished</dt>
                <dd>{new Date(run.finishedAt).toLocaleString()}</dd>
              </>
            )}
          </dl>
          <button
            className="btn line sm"
            type="button"
            onClick={() =>
              void saveResponse(
                Response.json({ ...runMetadata(run), definitionHash: record.definitionHash }),
                'run-' + run.id + '.json',
              )
            }
          >
            Export metadata
          </button>{' '}
          IDs, status, usage and timing only
        </details>
      )}
      {run.kind === 'run' && !inChat && (
        <p className="wf-run-outcome" role="note">
          <InfoIcon />
          <span>This chat was deleted. Saved step output is still available here.</span>
        </p>
      )}
      <div className="wf-body">
        <div className="wf-canvas">
          <Suspense fallback={<GraphWait />}>
            <FlowGraph
              steps={graphSteps}
              labels={labels}
              sparks={sparkById}
              states={states}
              finished={finished}
              asking={askingIds}
              selected={selectedId}
              label={`Graph of this run: ${done}`}
            />
          </Suspense>
        </div>
        <div className="wf-col wf-col-right">
          <h3>All steps</h3>
          <RunStepList
            members={members}
            steps={run.steps}
            labels={labels}
            sparkById={sparkById}
            asking={askingIds}
            selected={selectedId}
            now={now}
            onSelect={setPicked}
          />
          {selected && (
            <RunStepPanel
              step={selected}
              label={labels.get(selected.stepId) ?? selected.stepId}
              spark={sparkById.get(selected.sparkId)}
              member={members.find((member) => member.runId === selected.runId)}
              approvalId={asking.get(selected.stepId) ?? null}
              passedTo={passedTo(run.steps, selected.stepId).map((stepId) => ({
                stepId,
                label: labels.get(stepId) ?? stepId,
              }))}
              now={now}
              inChat={inChat}
              onSelect={setPicked}
              onOpenTurn={() => {
                const anchor =
                  run.runId && selected.runId ? agentAnchor(run.runId, selected.runId) : null;
                if (anchor) revealStep(anchor);
                openChat(anchor);
              }}
              onOpenCard={(approvalId) => openChat(approvalAnchor(approvalId))}
            />
          )}
          {selected?.runId && chat.data && (
            <StepEvidence key={selected.runId} runId={selected.runId} chat={chat.data} />
          )}
        </div>
      </div>
    </section>
  );
}

export function RunView({ runId, seed, ...rest }: RunViewProps) {
  const run = useWorkflowRun(runId, seed);
  if (run.data) return <Loaded run={run.data} {...rest} />;
  return (
    <section className="wf-editor wf-run" aria-label="Workflow run" aria-busy={run.isPending}>
      <header className="wf-bar">
        <button type="button" className="btn ghost sm" onClick={rest.onBack}>
          <BackIcon />
          {rest.backLabel}
        </button>
      </header>
      {run.error && (
        <p className="wf-problem wf-error" role="alert">
          <WarnIcon />
          <span>
            <b>Couldn’t load this run</b> · {run.error.message}
          </span>
        </p>
      )}
    </section>
  );
}
