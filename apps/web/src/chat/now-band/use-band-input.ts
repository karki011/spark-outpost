import { useSyncExternalStore } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  isTerminalRunStatus,
  type Approval,
  type ConversationDetail,
  type Run,
  type WorkflowRun,
} from '@spark-outpost/contracts';
import { workingSparkMembers } from '../../crew/conversation-crew.ts';
import { cardTitle, titleText } from '../approvals/approval-title.ts';
import { checkpointTitle } from '../checkpoints/checkpoint-model.ts';
import { useLeadSteps, type LeadSteps } from '../../crew/lead-steps.ts';
import { runAgent } from '../../crew/crew-projection.ts';
import { createWorkflowRunsApi } from '../../crew-flows/runs-api.ts';
import { workflowRunOfTurnQueryFor } from '../../crew-flows/use-workflow-runs.ts';
import { roundOfTurn, roundTitle } from '../automated/round-card-model.ts';
import { usePlaceApi } from '../../places/PlaceScope.tsx';
import { createPrFollowUpApi, prWatchesQueryFor } from '../pull-request/pr-follow-up-api.ts';
import { checkpointSummary } from '../status/pending-summary.ts';
import { hideSecrets } from '../status/status-text.ts';
import { usageWaitLine } from '../wait-label.ts';
import { stepKind, UNNAMED_COMMAND } from '../status/step-activity.ts';
import { latestWork, type LiveReport, type StatusStore } from '../status/status-store.ts';
import { activeRun, topLevelRuns } from '../turns.ts';
import { currentStep, isWorkflowTurn, stepMembers } from '../workflow-card/workflow-card-model.ts';
import type {
  BandInput,
  RoundFact,
  SparkFact,
  TaskFact,
  TurnFact,
  WorkflowFact,
} from './band-model.ts';
import { quietSince, workDoing } from './band-text.ts';

const WORKFLOW_POLL_MS = 5_000;

function isLive(run: Run): boolean {
  return run.status === 'queued' || run.status === 'running' || run.status === 'awaiting_approval';
}

export function outsideRuns(detail: ConversationDetail): Run[] {
  return topLevelRuns(detail).filter(
    (run) => isLive(run) && (run.prFollowUp === true || run.workflowLane === true),
  );
}

function liveDoing(work: LiveReport | null | undefined): string | null {
  return work?.working ? hideSecrets(workDoing(work)) : null;
}

function liveQuiet(work: LiveReport | null | undefined): number | null {
  return work?.working ? quietSince(work) : null;
}

function leadLabel(leads: LeadSteps, runId: string): string | undefined {
  const label = leads.get(runId)?.label.trim();
  if (label === undefined) return undefined;
  if (!/\s/.test(label) && stepKind(label) === 'run') return UNNAMED_COMMAND;
  return hideSecrets(label);
}

function turnDoing(lead: string | undefined, work: LiveReport | null): string | null {
  if (lead === undefined) return liveDoing(work);
  const todo = work?.working ? work.todo : undefined;
  return todo ? `${lead} · ${hideSecrets(todo)}` : lead;
}

function quietOf(leads: LeadSteps, runId: string, work: LiveReport | null | undefined) {
  const lead = leads.get(runId);
  return lead ? (lead.quietSince ?? null) : liveQuiet(work);
}

function askedTitle(card: Approval): string {
  const { checkpoint } = card.payload;
  if (!checkpoint) return titleText(cardTitle(card));
  return checkpointSummary(checkpoint, checkpointTitle(checkpoint)).full;
}

function waitingOn(detail: ConversationDetail, run: Run): TurnFact['waitingOn'] {
  if (run.status !== 'awaiting_approval') return undefined;
  const runIds = new Set([
    run.id,
    ...detail.runs.filter((child) => child.parentRunId === run.id).map((child) => child.id),
  ]);
  const card = detail.approvals.find(
    (approval) => approval.status === 'pending' && runIds.has(approval.runId),
  );
  return { title: card ? askedTitle(card) : null };
}

function hasShownWork(detail: ConversationDetail, runId: string): boolean {
  const inTurn = new Set([
    runId,
    ...detail.runs.filter((run) => run.parentRunId === runId).map((run) => run.id),
  ]);
  return (
    [...inTurn].some((id) => (detail.activity[id]?.length ?? 0) > 0) ||
    detail.messages.some(
      (message) =>
        message.role === 'assistant' && message.runId !== null && inTurn.has(message.runId),
    )
  );
}

function usageWait(detail: ConversationDetail, runId: string): string | null {
  const run = detail.runs.find((candidate) => candidate.id === runId);
  return run?.status === 'queued' && run.usageWaitUntil ? usageWaitLine(run.usageWaitUntil) : null;
}

function startedAt(run: Run): number | null {
  const at = Date.parse(run.startedAt ?? run.createdAt);
  return Number.isFinite(at) ? at : null;
}

function sparksOf(detail: ConversationDetail, runs: readonly Run[]): SparkFact[] {
  return runs.flatMap((run) => {
    const orchestration = detail.orchestrations?.[run.id];
    return workingSparkMembers(orchestration)
      .filter((member) => member.runId !== run.id)
      .map((member) => ({
        runId: member.runId,
        owner: run.id,
        name: member.name,
        doing: orchestration
          ? hideSecrets(
              runAgent(member, orchestration, detail.activity[member.runId] ?? []).line,
            ) || null
          : null,
      }));
  });
}

function tasksOf(
  detail: ConversationDetail,
  runs: readonly Run[],
  sparks: readonly SparkFact[],
): TaskFact[] {
  const owners = [
    ...runs.map((run) => [run.id, run.id] as const),
    ...sparks.map((spark) => [spark.runId, spark.owner] as const),
  ];
  return owners.flatMap(([runId, owner]) =>
    (detail.backgroundTasks?.[runId] ?? [])
      .filter((task) => task.state === 'running')
      .map((task) => ({
        runId,
        owner,
        taskId: task.id,
        title: hideSecrets(task.command ?? task.title),
        canStop: task.canStop,
        since: task.startedAt,
      })),
  );
}

function workflowFact(
  detail: ConversationDetail,
  turnRunId: string,
  run: WorkflowRun | undefined,
): WorkflowFact[] {
  if (!run || run.kind !== 'run' || isTerminalRunStatus(run.status)) return [];
  return [
    {
      turnRunId,
      workflowRunId: run.id,
      name: run.workflowName,
      step: usageWait(detail, turnRunId) ?? currentStep(run, stepMembers(detail, turnRunId)),
      run,
    },
  ];
}

export interface BandFacts {
  input: BandInput;
  inThread: readonly string[];
}

export function useBandInput(detail: ConversationDetail, store: StatusStore): BandFacts {
  const live = useSyncExternalStore(store.subscribe, () => store.snapshot().live);
  const inThread = useSyncExternalStore(store.subscribe, () => store.snapshot().headsInView);
  const leads = useLeadSteps();
  const reportOf = (runId: string) => live.find((report) => report.id === runId);
  const turnRun = activeRun(detail);
  const outside = outsideRuns(detail);
  const rounds = outside.filter((run) => run.prFollowUp === true);
  const running = turnRun ? [turnRun, ...outside] : outside;
  const workflowRunIds = running
    .filter((run) => run.workflowLane === true || isWorkflowTurn(detail, run))
    .map((run) => run.id);
  const workflowRunsApi = usePlaceApi(createWorkflowRunsApi);
  const workflowRuns = useQueries({
    queries: workflowRunIds.map((turnRunId) => ({
      ...workflowRunOfTurnQueryFor(workflowRunsApi, turnRunId),
      refetchInterval: WORKFLOW_POLL_MS,
    })),
  });
  const watches = useQuery({
    ...prWatchesQueryFor(usePlaceApi(createPrFollowUpApi), detail.conversation.id),
    enabled: rounds.length > 0,
  }).data?.watches;
  const sparks = sparksOf(detail, running);
  const elsewhere = new Set([
    ...outside.map((run) => run.id),
    ...sparks.map((spark) => spark.runId),
  ]);
  const work = turnRun ? latestWork(live.filter((report) => !elsewhere.has(report.id))) : null;
  const turn: TurnFact | null =
    turnRun && reportOf(turnRun.id)?.ended !== true
      ? {
          runId: turnRun.id,
          doing: usageWait(detail, turnRun.id) ?? turnDoing(leadLabel(leads, turnRun.id), work),
          since: startedAt(turnRun),
          quietSince: usageWait(detail, turnRun.id) ? null : quietOf(leads, turnRun.id, work),
          stepped: hasShownWork(detail, turnRun.id),
          waitingOn: waitingOn(detail, turnRun),
        }
      : null;
  const roundFacts: RoundFact[] = rounds.map((run) => ({
    runId: run.id,
    title: roundTitle(watches ? roundOfTurn(watches, run.id) : null),
    doing: leadLabel(leads, run.id) ?? liveDoing(reportOf(run.id)),
    since: startedAt(run),
    quietSince: quietOf(leads, run.id, reportOf(run.id)),
  }));
  return {
    input: {
      turn,
      rounds: roundFacts,
      sparks,
      workflows: workflowRunIds.flatMap((turnRunId, index) =>
        workflowFact(detail, turnRunId, workflowRuns[index]?.data),
      ),
      tasks: tasksOf(detail, running, sparks),
    },
    inThread,
  };
}
