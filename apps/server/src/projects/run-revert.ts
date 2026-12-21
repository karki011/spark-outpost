import {
  isTerminalRunStatus,
  runStatusSchema,
  type RevertRunResponse,
  type RunChange,
  type RunRevertCheck,
} from '@spark-outpost/contracts';
import { hostedCheckoutAt } from '../hosted/checkout/layout.ts';
import { branchesStackedOn } from '../persistence/chat-worktrees.ts';
import type { Queryable } from '../persistence/db.ts';
import { saveFileReverts, type NewFileRevert } from '../persistence/file-reverts.ts';
import {
  clearReverted,
  getSnapshot,
  laterRunsOnRoot,
  listBackups,
  markReverted,
  type FileBackup,
} from '../persistence/run-snapshots.ts';
import { relativeInside } from './path-policy.ts';
import { blobsAt, changedSinceRun, fileFate, sameContent, type FileFate } from './revert-checks.ts';
import {
  REMOVED_FOLDER_REASON,
  RevertConflictError,
  RunNotFoundError,
  changesWhilePresent,
  readIfPresent,
  restoreBackups,
  snapshotSource,
} from './run-changes.ts';
import { runBaseUntil } from './run-base.ts';
import { gitChanges, revertGitChanges, worktreeBlob } from './snapshot.ts';

const REASONS = {
  noSnapshot: 'This run made no snapshot.',
  working: 'The run is still working.',
  hosted: 'A hosted run’s files are changed only by its agent.',
  reverted: 'This run was already reverted.',
  nothing: 'The files this run changed are already as they were before it.',
  allSkipped:
    'Every file this run changed was changed again after it, so nothing was reverted. Revert them by hand if you need to.',
};

interface RevertPlan {
  restore: RunChange[];
  skipped: RunChange[];
  rows: NewFileRevert[];
  apply(): Promise<void>;
}

interface Sorted {
  restore: RunChange[];
  skipped: RunChange[];
  rows: NewFileRevert[];
}

function emptySorted(): Sorted {
  return { restore: [], skipped: [], rows: [] };
}

function sortInto(sorted: Sorted, fate: FileFate, file: RunChange, row: NewFileRevert): void {
  if (fate === 'skip') sorted.skipped.push(file);
  if (fate !== 'restore') return;
  sorted.restore.push(file);
  sorted.rows.push(row);
}

async function gitPlan(
  db: Queryable,
  runId: string,
  root: string,
  ref: string,
  endRef: string | null,
): Promise<RevertPlan | null> {
  const later = await laterRunsOnRoot(db, runId, root);
  const nextRef = later.find((other) => other.kind === 'git')?.ref ?? null;
  const stacked = await branchesStackedOn(db, root);
  const end = endRef ?? nextRef;
  return changesWhilePresent(root, async () => {
    const base = await runBaseUntil(root, ref, nextRef, stacked);
    const files = await gitChanges(root, base, end);
    const original = await blobsAt(root, base, files);
    const ended = end ? await blobsAt(root, end, files) : null;
    const sorted = emptySorted();
    for (const file of files) {
      const current = await worktreeBlob(root, file.path);
      const before = original.get(file.path) ?? null;
      const states = {
        current,
        original: before,
        ended: ended ? (ended.get(file.path) ?? null) : undefined,
      };
      const fate = fileFate(states, (left, right) => left === right);
      sortInto(sorted, fate, file, { path: file.path, beforeBlob: current, afterBlob: before });
    }
    return { ...sorted, apply: () => revertGitChanges(root, base, sorted.restore) };
  });
}

function backupChange(backup: FileBackup, current: Buffer | null): RunChange['change'] {
  if (!backup.existed) return 'added';
  return current === null ? 'deleted' : 'modified';
}

async function filesPlan(db: Queryable, runId: string, root: string): Promise<RevertPlan> {
  const laterRunIds = (await laterRunsOnRoot(db, runId, root)).map((other) => other.runId);
  const sorted = emptySorted();
  const restoring: FileBackup[] = [];
  for (const backup of await listBackups(db, runId)) {
    const relative = relativeInside(root, backup.path);
    if (!relative) continue;
    const current = await readIfPresent(backup.path);
    const original = backup.existed ? backup.content : null;
    if (sameContent(current, original)) continue;
    const wanted = new Set([backup.path]);
    const seen = new Map([[backup.path, current]]);
    const moved = await changedSinceRun(db, runId, laterRunIds, wanted, seen);
    const file = { path: relative, change: backupChange(backup, current) };
    sortInto(sorted, moved ? 'skip' : 'restore', file, {
      path: relative,
      beforeBlob: null,
      afterBlob: null,
    });
    if (!moved) restoring.push(backup);
  }
  return { ...sorted, apply: () => restoreBackups(restoring.map((backup) => ({ backup }))) };
}

interface Planned {
  check: RunRevertCheck;
  plan: RevertPlan | null;
}

function refused(revertedAt: string | null, reason: string, plan?: RevertPlan): Planned {
  return {
    check: {
      revertible: false,
      revertedAt,
      restore: [],
      skipped: plan?.skipped ?? [],
      reason,
    },
    plan: null,
  };
}

async function planRunRevert(db: Queryable, workspaceId: string, runId: string): Promise<Planned> {
  const state = await getSnapshot(db, workspaceId, runId);
  if (!state) throw new RunNotFoundError();
  const revertedAt = state.revertedAt?.toISOString() ?? null;
  const { snapshot } = state;
  if (revertedAt) return refused(revertedAt, REASONS.reverted);
  if (!snapshot) return refused(revertedAt, REASONS.noSnapshot);
  if (!isTerminalRunStatus(runStatusSchema.parse(state.status))) {
    return refused(revertedAt, REASONS.working);
  }
  if (hostedCheckoutAt(snapshot.root)) return refused(revertedAt, REASONS.hosted);
  if ((await snapshotSource(db, runId, snapshot.root)).gone) {
    return refused(revertedAt, REMOVED_FOLDER_REASON);
  }
  const plan =
    snapshot.kind === 'git' && snapshot.ref
      ? await gitPlan(db, runId, snapshot.root, snapshot.ref, state.endRef)
      : await filesPlan(db, runId, snapshot.root);
  if (!plan) return refused(revertedAt, REMOVED_FOLDER_REASON);
  if (plan.restore.length === 0) {
    const reason = plan.skipped.length > 0 ? REASONS.allSkipped : REASONS.nothing;
    return refused(revertedAt, reason, plan);
  }
  const { restore, skipped } = plan;
  return { check: { revertible: true, revertedAt, restore, skipped, reason: null }, plan };
}

export async function runRevertCheck(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<RunRevertCheck> {
  return (await planRunRevert(db, workspaceId, runId)).check;
}

export async function revertRun(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<RevertRunResponse> {
  const { check, plan } = await planRunRevert(db, workspaceId, runId);
  if (!plan) throw new RevertConflictError(check.reason ?? 'This run cannot be reverted.');
  const revertedAt = await markReverted(db, runId);
  if (!revertedAt) throw new RevertConflictError(REASONS.reverted);
  try {
    await plan.apply();
    await saveFileReverts(db, { runId, position: 0 }, plan.rows);
  } catch (error) {
    await clearReverted(db, runId);
    throw error;
  }
  return { restored: plan.restore, skipped: plan.skipped, revertedAt: revertedAt.toISOString() };
}
