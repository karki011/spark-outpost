import {
  TRY_IT_WORKFLOW_ID,
  planWorkflow,
  sparkWho,
  workflowOutcome,
  type ExpandedStep as WorkflowStep,
  type ExpandedWorkflow as Workflow,
  type WorkflowRunStatus,
  type WorkflowStepState,
} from '@spark-outpost/contracts';
import {
  childFields,
  hasProject,
  publishOrchestration,
  runSparkChild,
  settingsFor,
  settingsRoute,
  type Handoff,
} from '../orchestration/spark-child.ts';
import {
  sparkInherits,
  SPARKS_NEED_GATED,
  type InheritedFrom,
} from '../orchestration/spark-inherits.ts';
import type { SparkRunSettings } from '../orchestration/spark-settings.ts';
import { sparkWorkMark } from '../orchestration/spark-work.ts';
import { agentDefinitions } from '../agents/acp/agents.ts';
import type { TurnResult } from '../workflow/agent-turn.ts';
import { reviewStepPrompt, type ReviewPermission } from '../github-inbox/review/prompt.ts';
import {
  STEP_OUTCOME_UNKNOWN,
  finishWorkflowRun,
  settleStep,
  startStep,
  type TurnWorkflowRun,
} from './run-records.ts';
import { checkoutStepLine, reviewPlaceLine, type PullPlace } from './pr-checkout.ts';
import type { BaseUpdate } from '../approvals/base-update.ts';
import { chatBaseUpdate } from '../workflow/step-base.ts';
import { stepPlaceFor } from './step-place-gather.ts';
import { isUnattended } from './step-place.ts';
import { settleStepResult, workflowStepResults, type StepResult } from './step-results.ts';
import { removeReviewStepCopies } from '../chat-files/research-copies.ts';
import { stepJobPrompt, type StepNote, type StepTicket } from './step-prompt.ts';
import { handoffTickets } from './handoff-tickets.ts';
import { previousRunsFor } from './previous-runs.ts';
import { assignmentFor } from './assigned-settings.ts';
import { recordFailedStepAgent } from './failed-step-agent.ts';
import { resolveStepAgent, type StepAgentDeps } from './step-agent.ts';
import { stepAgentDeps } from './step-agent-deps.ts';
import { runsInChat, stepSparks, type StepSpark } from './step-sparks.ts';
import { requeueWorkflowStep } from '../persistence/usage-waits.ts';
import type { RunHold } from '../workflow/usage-hold.ts';
import {
  usageWaitUntil,
  waitsOutUsageLimits,
  type UsageLimitStop,
} from '../workflow/usage-wait.ts';

export const SPARK_GONE = 'This step’s Spark no longer exists.';
export const STEP_CRASHED = 'The step stopped with an unexpected error.';
export const REVIEW_GONE = 'This review no longer exists, so the step did not run.';

type Settled = Exclude<WorkflowStepState, 'waiting' | 'running'>;

interface StepEnd {
  id: string;
  state: Settled | 'lease_lost';
  note: string | null;
  held?: UsageLimitStop;
}

export interface WorkflowEnd {
  status: Exclude<WorkflowRunStatus, 'running'>;
  stoppedBy: string | null;
  steps: StepNote[];
}

export interface WorkflowHeld {
  held: RunHold;
}

export interface ReviewOptions {
  material: string;
  permission: ReviewPermission;
}

export interface RunOptions {
  findings?: boolean;
  review?: ReviewOptions | null;
  pull?: PullPlace;
  pullMaterial?: string | null;
}

interface Running {
  h: Handoff;
  turn: TurnWorkflowRun;
  options: RunOptions;
  sparks: ReadonlyMap<string, StepSpark>;
  inherits: InheritedFrom | null;
  agents: Omit<StepAgentDeps, 'appliesMode'>;
  place: string | null;
  previousRuns: string[];
  tickets: StepTicket[];
  states: Record<string, WorkflowStepState>;
  prompted: Set<string>;
  notes: Map<string, string | null>;
  waits: number | null;
  progressed: boolean;
  held: UsageLimitStop | null;
}

function waitsOut(run: Running, stop: UsageLimitStop | undefined): stop is UsageLimitStop {
  if (!stop || run.waits === null) return false;
  const waits = run.progressed ? 0 : run.waits;
  return usageWaitUntil(stop.resetsAt, waits, new Date()) !== null;
}

function endOf(run: Running, id: string, result: TurnResult): StepEnd {
  if (result.outcome === 'lease_lost') return { id, state: 'lease_lost', note: null };
  if (result.outcome === 'failed' && waitsOut(run, result.usageLimit)) {
    return { id, state: 'failed', note: result.error, held: result.usageLimit };
  }
  if (result.outcome === 'succeeded') return { id, state: 'succeeded', note: result.text };
  if (result.outcome === 'cancelled') return { id, state: 'cancelled', note: null };
  return { id, state: 'failed', note: result.error ?? (result.text || null) };
}

function whoOf(run: Running, step: WorkflowStep): string {
  const spark = run.sparks.get(step.sparkId);
  return spark ? sparkWho(spark) : 'a Spark that no longer exists';
}

function noteOf(run: Running, step: WorkflowStep): StepNote {
  return {
    stepId: step.id,
    who: whoOf(run, step),
    state: run.states[step.id] ?? 'waiting',
    note: run.notes.get(step.id) ?? null,
  };
}

function passedOn(run: Running, step: WorkflowStep, workflow: Workflow): StepNote[] {
  const parents = new Set(step.dependsOn);
  return workflow.steps
    .filter((parent) => parents.has(parent.id))
    .map((parent) => noteOf(run, parent))
    .filter((note) => note.state === 'succeeded' || note.state === 'failed');
}

export function stepEditsOffered(provider: string): boolean {
  const definitions: Readonly<Record<string, { cli?: string | null } | undefined>> =
    agentDefinitions;
  return definitions[provider]?.cli === 'claude';
}

interface StepAccess {
  provider: string;
  editing: boolean;
  updating: boolean;
  base: BaseUpdate | null;
}

async function earlierResults(run: Running, step: WorkflowStep): Promise<StepResult[]> {
  if (run.turn.run.kind !== 'review') return [];
  const parents = new Set(step.dependsOn);
  const results = await workflowStepResults(run.h.deps.db, run.turn.run.id);
  return results.filter((result) => parents.has(result.stepId));
}

function promptFor(
  run: Running,
  step: WorkflowStep,
  spark: StepSpark,
  access: StepAccess,
  results: readonly StepResult[],
): string {
  const { h, turn } = run;
  const review = run.options.review;
  if (turn.run.kind === 'review' && review) {
    return reviewStepPrompt({
      spark,
      provider: access.provider,
      workflow:
        turn.workflow.id === TRY_IT_WORKFLOW_ID
          ? null
          : { name: turn.workflow.name, stepId: step.id, stepPrompt: step.prompt },
      material: review.material,
      place: reviewPlaceLine(run.options.pull ?? { kind: 'none' }),
      permission: review.permission,
      earlier: passedOn(run, step, turn.workflow),
      results,
    });
  }
  const edits = (turn.edits || turn.updateBase) && hasProject(h.input) && turn.run.kind !== 'test';
  return stepJobPrompt({
    spark,
    provider: access.provider,
    workflowName: turn.workflow.name,
    stepId: step.id,
    stepPrompt: step.prompt,
    message: turn.message,
    hasProject: hasProject(h.input),
    earlier: passedOn(run, step, turn.workflow),
    testRun: turn.run.kind === 'test',
    edits: access.editing || access.updating ? 'yes' : edits ? 'unsupported' : 'no',
    ...(access.base ? { baseUpdate: access.base } : {}),
    findings: run.options.findings === true,
    place: run.place,
    pullMaterial: run.options.pullMaterial ?? null,
    previousRuns: run.previousRuns,
    tickets: run.tickets,
  });
}

async function stepAccess(run: Running, provider: string): Promise<StepAccess> {
  const { h, turn } = run;
  const offered = hasProject(h.input) && turn.run.kind === 'run' && stepEditsOffered(provider);
  const wantsBase = offered && turn.updateBase && run.options.pull?.kind !== 'checkout';
  const base = wantsBase
    ? await chatBaseUpdate(h.deps.db, h.input.identity.threadId).catch(() => null)
    : null;
  return { provider, editing: offered && turn.edits, updating: base !== null, base };
}

function stepAgent(run: Running, step: WorkflowStep, base: SparkRunSettings, reviewRun: boolean) {
  const assignment = assignmentFor(run.turn.assignments, step.sparkId);
  return resolveStepAgent(base, step.agents ?? [], assignment, {
    ...run.agents,
    appliesMode: !reviewRun,
  });
}

async function launch(run: Running, step: WorkflowStep, index: number): Promise<StepEnd> {
  const { h, turn } = run;
  const spark = run.sparks.get(step.sparkId);
  if (!spark) return { id: step.id, state: 'failed', note: SPARK_GONE };
  if (turn.run.kind === 'review' && !run.options.review) {
    return { id: step.id, state: 'failed', note: REVIEW_GONE };
  }
  if (!run.inherits) return { id: step.id, state: 'failed', note: SPARKS_NEED_GATED };
  const reviewRun = turn.run.kind === 'review';
  const { inChat, place } = run.inherits;
  const resolved = await stepAgent(
    run,
    step,
    settingsFor(h, spark, { inChat, appliesOwnMode: !reviewRun, place }),
    reviewRun,
  );
  if (resolved.failed !== null) {
    await recordFailedStepAgent(h.deps.db, turn.run.id, step.id, resolved.attempted);
    return { id: step.id, state: 'failed', note: resolved.failed };
  }
  const { settings, assigned } = resolved;
  const testRun = turn.run.kind === 'test';
  const access = await stepAccess(run, settings.provider);
  const editing = access.editing || access.updating;
  let stepRunId: string | null = null;
  try {
    const work = editing
      ? {}
      : await sparkWorkMark(h.deps.db, h.input, {
          kind: 'step',
          origin: 'step',
          spark,
          settings,
          reviewRun,
          testRun,
          beforePublish: turn.triggerKind === 'before_publish',
        });
    run.prompted.add(step.id);
    const result = await runSparkChild(
      h,
      {
        role: 'spark',
        stepIndex: index,
        attempt: 1,
        agentLabel: sparkWho(spark),
        ...childFields(settings),
        mode: hasProject(h.input) || run.options.pull?.kind === 'checkout' ? 'ask' : 'chat',
        prompt: promptFor(run, step, spark, access, await earlierResults(run, step)),
        route: {
          name: spark.name,
          routedBy: 'fixed',
          spark: {
            id: spark.id,
            role: spark.role,
            only: !turn.continues,
            step: step.id,
            ...(testRun ? { test: true } : {}),
            ...(editing ? { edits: true } : {}),
            ...(access.updating ? { updateBase: true } : {}),
            ...work,
            ...(reviewRun ? { review: true } : {}),
            ...(turn.run.kind === 'run' && isUnattended(turn.run.source)
              ? { unattended: true }
              : {}),
            ...settingsRoute(settings),
            ...(assigned ? { assigned } : {}),
          },
        },
      },
      (runId) => {
        stepRunId = runId;
        return startStep(h.deps.db, turn.run.id, step.id, runId);
      },
    );
    return endOf(run, step.id, result);
  } catch (error) {
    console.error(`Workflow step ${step.id} failed unexpectedly`, error);
    return { id: step.id, state: 'failed', note: STEP_CRASHED };
  } finally {
    if (reviewRun && stepRunId) await dropStepCopies(h, stepRunId);
  }
}

async function dropStepCopies(h: Handoff, stepRunId: string): Promise<void> {
  if (!h.deps.researchCopies) return;
  await removeReviewStepCopies(h.deps.researchCopies, stepRunId).catch((error: unknown) => {
    console.error(`Could not remove the repo copies of review step run ${stepRunId}`, error);
  });
}

async function requeue(run: Running, id: string, stop: UsageLimitStop): Promise<void> {
  run.states[id] = 'waiting';
  run.notes.set(id, null);
  run.prompted.delete(id);
  run.held = laterReset(run.held, stop);
  await requeueWorkflowStep(run.h.deps.db, run.turn.run.id, id);
}

async function laneWaits(h: Handoff): Promise<number | null> {
  if (h.input.workflowLane !== true || !waitsOutUsageLimits(h.input)) return null;
  return (await h.deps.runStore.usageWait(h.lease.runId)).waits;
}

function laterReset(held: UsageLimitStop | null, stop: UsageLimitStop): UsageLimitStop {
  if (held?.resetsAt == null) return stop;
  if (stop.resetsAt === null) return held;
  return stop.resetsAt > held.resetsAt ? stop : held;
}

async function settle(run: Running, id: string, state: Settled, note: string | null) {
  run.states[id] = state;
  run.notes.set(id, note);
  if (state === 'succeeded' && run.turn.run.kind === 'review') {
    await settleStepResult(run.h.deps.db, run.turn.run.id, id, note);
  }
  await settleStep(run.h.deps.db, run.turn.run.id, id, state, note);
}

function startingStates(turn: TurnWorkflowRun): Running['states'] {
  return Object.fromEntries(turn.run.steps.map((step) => [step.stepId, step.state]));
}

function inputOn(h: Handoff, pull: PullPlace): Handoff['input'] {
  if (pull.kind !== 'checkout') return h.input;
  const others = h.input.projectRoots.filter((root) => root !== pull.replaces);
  return { ...h.input, projectRoots: [pull.path, ...others] };
}

async function placeOf(h: Handoff, turn: TurnWorkflowRun, pull: PullPlace, attached: boolean) {
  const place = await stepPlaceFor({ db: h.deps.db, input: inputOn(h, pull), turn });
  const line = checkoutStepLine(pull, attached);
  return [line, place].filter((part) => part !== null).join('\n\n') || null;
}

async function previousRunsOf(h: Handoff, turn: TurnWorkflowRun, options: RunOptions) {
  if (!h.input.workflowLane || options.findings !== true) return [];
  const ask = { db: h.deps.db, workspaceId: h.input.workspaceId, turnRunId: h.lease.runId, turn };
  return previousRunsFor(ask).catch((error: unknown) => {
    console.error('Could not read the earlier runs of a scheduled workflow', error);
    return [];
  });
}

export async function runWorkflow(
  h: Handoff,
  turn: TurnWorkflowRun,
  options: RunOptions = {},
): Promise<WorkflowEnd | WorkflowHeld | 'lease_lost'> {
  const { steps } = turn.workflow;
  const inChat = await runsInChat(h.deps.db, turn);
  const run: Running = {
    h,
    turn,
    options,
    sparks: await stepSparks(
      h.deps.db,
      h.input.workspaceId,
      steps.map((step) => step.sparkId),
    ),
    inherits: await sparkInherits(h, inChat),
    agents: await stepAgentDeps(h.deps.db, h.input.workspaceId, (id) => h.deps.providers.has(id)),
    place: await placeOf(h, turn, options.pull ?? { kind: 'none' }, Boolean(options.pullMaterial)),
    previousRuns: await previousRunsOf(h, turn, options),
    tickets: await handoffTickets({
      db: h.deps.db,
      turnRunId: h.lease.runId,
      turn,
      conversationId: h.input.identity.threadId,
    }),
    states: startingStates(turn),
    prompted: new Set(turn.run.steps.flatMap((step) => (step.runId ? [step.stepId] : []))),
    notes: new Map(turn.run.steps.map((step) => [step.stepId, step.note])),
    waits: await laneWaits(h),
    progressed: false,
    held: null,
  };
  for (const step of turn.run.steps) {
    if (step.state === 'running') await settle(run, step.stepId, 'failed', STEP_OUTCOME_UNKNOWN);
  }
  const running = new Map<string, Promise<StepEnd>>();
  let leaseLost = false;

  for (;;) {
    const aborted = h.control.signal.aborted;
    const stopping = leaseLost || aborted || run.held !== null;
    const waiting = steps.filter((step) => run.states[step.id] === 'waiting');
    const keepsWaiting = leaseLost || (run.held !== null && !aborted);
    const plan = stopping
      ? { start: [], skip: keepsWaiting ? [] : waiting.map((step) => step.id) }
      : planWorkflow(steps, run.states);
    for (const id of plan.skip) await settle(run, id, 'skipped', null);
    for (const id of plan.start) {
      const index = steps.findIndex((step) => step.id === id);
      run.states[id] = 'running';
      running.set(id, launch(run, steps[index]!, index));
    }
    if (running.size === 0) break;
    const ended = await Promise.race(running.values());
    running.delete(ended.id);
    if (ended.state === 'lease_lost') {
      leaseLost = true;
      continue;
    }
    if (ended.held) {
      await requeue(run, ended.id, ended.held);
      continue;
    }
    if (ended.state === 'succeeded') run.progressed = true;
    await settle(run, ended.id, ended.state, ended.note);
    await publishOrchestration(h).catch(() => undefined);
  }

  if (leaseLost || h.control.reason() === 'lease_lost') return 'lease_lost';
  if (run.held && !h.control.signal.aborted) {
    return { held: { stop: run.held, progressed: run.progressed } };
  }
  const status = h.control.signal.aborted ? 'cancelled' : workflowOutcome(steps, run.states);
  const stoppedBy = status === 'failed' ? planWorkflow(steps, run.states).stoppedBy : null;
  await finishWorkflowRun(h.deps.db, turn.run.id, status, stoppedBy);
  const ran = steps.filter((step) => run.prompted.has(step.id));
  const needed = new Set(ran.flatMap((step) => step.dependsOn));
  return {
    status,
    stoppedBy,
    steps: steps.map((step) => ({ ...noteOf(run, step), last: !needed.has(step.id) })),
  };
}
