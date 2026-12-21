import { join } from 'node:path';
import { modeKind, modePosture, type AgentModeOption } from '@spark-outpost/contracts';
import type { Db } from '../persistence/db.ts';
import { STEP_ASK_RUN_REASON } from '../approvals/ask-run.ts';
import type { PublishGrant } from '../approvals/publish-policy.ts';
import { saveSnapshot, savedSnapshot, type RunSnapshot } from '../persistence/run-snapshots.ts';
import { backupBeforeEdit, snapshotOtherRoots, snapshotRun } from '../projects/run-changes.ts';
import type { QuestionGate } from '../providers/provider.ts';
import type { Append } from './agent-turn.ts';
import {
  createApprovalGate,
  type ApprovalGate,
  type EditObserver,
  type PlanModeHooks,
} from './approval-gate.ts';
import { ApprovalWaiters } from './approval-waiters.ts';
import { askTurnAutoWhy, chosenModeWhy } from './ask-auto.ts';
import { createQuestionGate } from './question-gate.ts';
import type { RunStore } from '../run-store/run-store.ts';
import type { RunObservations } from '../observations/run-observations.ts';
import { isEditingPosture } from '../orchestration/spark-capability.ts';
import { recordStepRefusal } from '../crew-flows/step-results.ts';
import { reviewStepCopies } from '../chat-files/research-copies.ts';

export interface AskRunOptions {
  db: Db;
  runStore: RunStore;
  runId: string;
  provider: string;
  mode: string | null;
  modes?: readonly AgentModeOption[] | undefined;
  extraAllowlist?: (() => readonly string[]) | undefined;
  append: Append;
  waiters?: ApprovalWaiters | undefined;
  pollMs?: number | undefined;
  timeoutMs?: number | undefined;
  onTimeout: () => void;
  observations?: RunObservations | undefined;
  researchCopies?: string | undefined;
  steerNote?: ((note: string) => Promise<unknown>) | undefined;
}

export interface AskTurn {
  identity: { threadId: string };
  workflowStep?: boolean | undefined;
  testRun?: boolean | undefined;
  reviewRun?: boolean | undefined;
  unattended?: boolean | undefined;
  stepEdits?: boolean | undefined;
  stepUpdatesBase?: boolean | undefined;
}

export interface DoRunOptions extends AskRunOptions {
  changesProject?: boolean | undefined;
  projectRoots: readonly string[];
  keepsCopies?: boolean;
  backupAlsoFor?: string | undefined;
  observe?: EditObserver | undefined;
  plans?: PlanModeHooks | undefined;
  publish?: PublishGrant | undefined;
  snapshot?: RunSnapshot | undefined;
}

export async function takeSnapshot(db: Db, runId: string, root: string): Promise<RunSnapshot> {
  try {
    return await snapshotRun(db, runId, root);
  } catch (error) {
    console.error(`Could not take a git snapshot for run ${runId}; recording file copies`, error);
    const snapshot: RunSnapshot = { kind: 'files', ref: null, root };
    await saveSnapshot(db, runId, snapshot);
    return snapshot;
  }
}

function gateBasics(options: AskRunOptions) {
  return {
    db: options.db,
    runStore: options.runStore,
    runId: options.runId,
    provider: options.provider,
    mode: options.mode,
    ...(options.modes ? { modes: options.modes } : {}),
    ...(options.extraAllowlist ? { extraAllowlist: options.extraAllowlist } : {}),
    append: options.append,
    waiters: options.waiters ?? new ApprovalWaiters(),
    ...(options.pollMs === undefined ? {} : { pollMs: options.pollMs }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    onTimeout: options.onTimeout,
    ...(options.observations ? { observations: options.observations } : {}),
    ...(options.steerNote ? { steerNote: options.steerNote } : {}),
  };
}

function reviewReads(options: AskRunOptions) {
  const { researchCopies, runId } = options;
  return researchCopies ? { readable: [join(reviewStepCopies(researchCopies), runId)] } : {};
}

function stepRefusals(options: AskRunOptions) {
  return (what: string, reason: string) =>
    recordStepRefusal(options.db, options.runId, { what, reason });
}

export function prepareAskRun(options: AskRunOptions, turn: AskTurn): ApprovalGate {
  return createApprovalGate({
    ...gateBasics(options),
    posture: 'read_only',
    askRun: true,
    ...(turn.unattended ? { unattended: true } : {}),
    ...(turn.testRun ? { holdsSends: true } : {}),
    ...(turn.reviewRun
      ? { readsOnly: true, onRefused: stepRefusals(options), ...reviewReads(options) }
      : {}),
    ...(turn.workflowStep ? { askRunReason: STEP_ASK_RUN_REASON } : {}),
    ...(turn.workflowStep && turn.stepEdits ? { askEdits: true } : {}),
    ...(turn.workflowStep && turn.stepUpdatesBase ? { askBaseUpdate: true } : {}),
    askAuto: async () =>
      turn.workflowStep
        ? chosenModeWhy(options.provider, options.mode, options.modes ?? [])
        : askTurnAutoWhy({
            db: options.db,
            conversationId: turn.identity.threadId,
            provider: options.provider,
            modes: options.modes ?? [],
          }),
    backup: async () => undefined,
  });
}

export function prepareSparkWorkRun(options: AskRunOptions, turn: AskTurn): ApprovalGate {
  const kind = modeKind(options.modes ?? [], options.mode);
  const posture = modePosture(options.provider, options.mode, kind);
  if (!isEditingPosture(posture)) return prepareAskRun(options, turn);
  return createApprovalGate({
    ...gateBasics(options),
    posture,
    changesProject: true,
    workRun: true,
    ...(turn.unattended ? { unattended: true } : {}),
    ...(turn.testRun ? { holdsSends: true } : {}),
    backup: async () => undefined,
  });
}

function doGate(options: DoRunOptions, backup: (paths: readonly string[]) => Promise<void>) {
  return {
    ...gateBasics(options),
    changesProject: options.changesProject === true,
    ...(options.observe ? { observe: options.observe } : {}),
    ...(options.plans ? { plans: options.plans } : {}),
    ...(options.publish ? { publish: options.publish } : {}),
    backup,
  };
}

type SnapshotOptions = Pick<
  DoRunOptions,
  'db' | 'runId' | 'projectRoots' | 'keepsCopies' | 'snapshot'
>;

async function primarySnapshot(options: SnapshotOptions, root: string): Promise<RunSnapshot> {
  return (
    options.snapshot ??
    (await savedSnapshot(options.db, options.runId, root)) ??
    (await takeSnapshot(options.db, options.runId, root))
  );
}

async function doRunSnapshots(options: SnapshotOptions): Promise<RunSnapshot[]> {
  const root = options.projectRoots[0];
  if (!root || options.keepsCopies === false) return [];
  const [primary, others] = await Promise.all([
    primarySnapshot(options, root),
    snapshotOtherRoots(options.db, options.runId, options.projectRoots),
  ]);
  return [primary, ...others];
}

export async function doRunSnapshot(options: SnapshotOptions): Promise<RunSnapshot | undefined> {
  return (await doRunSnapshots(options))[0];
}

async function backupEverywhere(
  db: Db,
  runIds: readonly string[],
  snapshots: readonly RunSnapshot[],
  paths: readonly string[],
): Promise<void> {
  for (const runId of runIds) {
    for (const snapshot of snapshots) await backupBeforeEdit(db, runId, snapshot, paths);
  }
}

export async function prepareDoRun(options: DoRunOptions): Promise<ApprovalGate | undefined> {
  if (!options.projectRoots[0]) return undefined;
  const snapshots = await doRunSnapshots(options);
  if (snapshots.length === 0) return createApprovalGate(doGate(options, async () => {}));
  const runIds = options.backupAlsoFor ? [options.runId, options.backupAlsoFor] : [options.runId];
  return createApprovalGate(
    doGate(options, (paths) => backupEverywhere(options.db, runIds, snapshots, paths)),
  );
}

export function prepareQuestions(
  options: AskRunOptions,
  approvals: ApprovalGate | undefined,
): QuestionGate {
  const gate =
    approvals ?? createApprovalGate({ ...gateBasics(options), backup: async () => undefined });
  return createQuestionGate(options.runStore, options.runId, gate, options.observations);
}
