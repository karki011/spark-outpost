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
import {
  saveFileReverts,
  saveSkippedReverts,
  type NewFileRevert,
} from '../persistence/file-reverts.ts';
import {
  clearReverted,
  getSnapshot,
  laterRunsOnRoot,
  listBackupEnds,
  listBackups,
  markReverted,
  type FileBackup,
  type RunSnapshot,
} from '../persistence/run-snapshots.ts';
import { relativeInside } from './path-policy.ts';
import { AMBIGUOUS_REASON, ownerOf, runAttribution, type Attribution } from './run-attribution.ts';
import {
  changedSinceRun,
  entriesAt,
  fileFate,
  sameContent,
  sameEntryIn,
  worktreeEntries,
  type FileFate,
} from './revert-checks.ts';
import {
  REMOVED_FOLDER_REASON,
  RevertConflictError,
  RunNotFoundError,
  changesWhilePresent,
  readIfPresent,
  restoreBackups,
  snapshotSource,
} from './run-changes.ts';
import { revertBase } from './run-base.ts';
import { gitChanges, revertGitChanges } from './snapshot.ts';

const REASONS = {
  noSnapshot: 'This run made no snapshot.',
  working: 'The run is still working.',
  hosted: 'A hosted run’s files are changed only by its agent.',
  reverted: 'This run was already reverted.',
  nothing: 'The files this run changed are already as they were before it.',
  allSkipped:
    'Every file this run changed was changed again after it, so nothing was reverted. Revert them by hand if you need to.',
  noEnd:
    'Spark did not record where this run ended, so it cannot tell its changes from later edits. Use Revert file on each file instead.',
};

interface RevertPlan {
  restore: RunChange[];
  skipped: RunChange[];
  rows: NewFileRevert[];
  ambiguous: boolean;
  apply(): Promise<void>;
}

interface Sorted {
  restore: RunChange[];
  skipped: RunChange[];
  rows: NewFileRevert[];
  ambiguous: boolean;
}

function emptySorted(): Sorted {
  return { restore: [], skipped: [], rows: [], ambiguous: false };
}

function ownFate(sorted: Sorted, fate: FileFate, path: string, mine: Attribution | null): FileFate {
  const owner = ownerOf(path, mine);
  if (owner === 'other') return 'already';
  if (owner === 'unsure' && fate !== 'already') sorted.ambiguous = true;
  return owner === 'shared' && fate === 'restore' ? 'skip' : fate;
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
  end: string,
  mine: Attribution | null,
): Promise<RevertPlan | null> {
  const later = await laterRunsOnRoot(db, runId, root);
  const nextRef = later.find((other) => other.kind === 'git')?.ref ?? null;
  const stacked = await branchesStackedOn(db, root);
  return changesWhilePresent(root, async () => {
    const base = await revertBase(root, ref, nextRef, end, stacked);
    const files = await gitChanges(root, base, end);
    const original = await entriesAt(root, base, files);
    const ended = await entriesAt(root, end, files);
    const current = await worktreeEntries(root, files);
    const same = await sameEntryIn(root);
    const sorted = emptySorted();
    for (const file of files) {
      const now = current.get(file.path) ?? null;
      const before = original.get(file.path) ?? null;
      const states = { current: now, original: before, ended: ended.get(file.path) ?? null };
      const row = {
        path: file.path,
        beforeBlob: now?.blob ?? null,
        afterBlob: before?.blob ?? null,
      };
      sortInto(sorted, ownFate(sorted, fileFate(states, same), file.path, mine), file, row);
    }
    return { ...sorted, apply: () => revertGitChanges(root, base, sorted.restore) };
  });
}

function backupChange(backup: FileBackup, current: Buffer | null): RunChange['change'] {
  if (!backup.existed) return 'added';
  return current === null ? 'deleted' : 'modified';
}

async function filesPlan(
  db: Queryable,
  runId: string,
  root: string,
  backups: readonly FileBackup[],
  mine: Attribution | null,
): Promise<RevertPlan> {
  const laterRunIds = (await laterRunsOnRoot(db, runId, root)).map((other) => other.runId);
  const sorted = emptySorted();
  const restoring: FileBackup[] = [];
  for (const backup of backups) {
    const relative = relativeInside(root, backup.path);
    if (!relative) continue;
    const current = await readIfPresent(backup.path);
    const original = backup.existed ? backup.content : null;
    if (sameContent(current, original)) continue;
    const wanted = new Set([backup.path]);
    const seen = new Map([[backup.path, current]]);
    const moved = await changedSinceRun(db, runId, laterRunIds, wanted, seen);
    const file = { path: relative, change: backupChange(backup, current) };
    const fate = ownFate(sorted, moved ? 'skip' : 'restore', relative, mine);
    if (fate === 'already') continue;
    sortInto(sorted, fate, file, {
      path: relative,
      beforeBlob: null,
      afterBlob: null,
    });
    if (fate === 'restore') restoring.push(backup);
  }
  return { ...sorted, apply: () => restoreBackups(restoring.map((backup) => ({ backup }))) };
}

async function planFor(
  db: Queryable,
  runId: string,
  snapshot: RunSnapshot,
  endRef: string | null,
): Promise<RevertPlan | null | 'no-end'> {
  const mine = await runAttribution(db, runId, snapshot.root);
  if (snapshot.kind === 'git' && snapshot.ref) {
    if (!endRef) return 'no-end';
    return gitPlan(db, runId, snapshot.root, snapshot.ref, endRef, mine);
  }
  const backups = await listBackups(db, runId);
  const ends = await listBackupEnds(db, runId);
  if (ends.length < backups.length) return 'no-end';
  return filesPlan(db, runId, snapshot.root, backups, mine);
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
  const plan = await planFor(db, runId, snapshot, state.endRef);
  if (plan === 'no-end') return refused(revertedAt, REASONS.noEnd);
  if (!plan) return refused(revertedAt, REMOVED_FOLDER_REASON);
  if (plan.ambiguous) return refused(revertedAt, AMBIGUOUS_REASON);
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
    const skippedPaths = plan.skipped.map((file) => file.path);
    await saveSkippedReverts(db, { runId, position: 0 }, skippedPaths);
  } catch (error) {
    await clearReverted(db, runId);
    throw error;
  }
  return { restored: plan.restore, skipped: plan.skipped, revertedAt: revertedAt.toISOString() };
}
