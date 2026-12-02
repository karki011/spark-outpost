import {
  CHECKPOINT_OPTION,
  type CheckpointPayload,
  type InvolvementLevel,
  type RunChange,
  type RunChanges,
} from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import type { RunCards } from '../run-store/run-store.ts';
import {
  getSnapshot,
  listBackups,
  listRootSnapshots,
  saveBackupEnds,
  saveRootSnapshotEnd,
  saveSnapshotEnd,
} from '../persistence/run-snapshots.ts';
import { readIfPresent } from '../projects/run-changes.ts';
import { changedFiles, currentBranch } from '../projects/chat-worktrees.ts';
import { liveRunBase } from '../projects/run-base.ts';
import {
  gitDiffSince,
  headCommit,
  takeGitEndSnapshot,
  type FileStat,
} from '../projects/snapshot.ts';
import type { Append } from './agent-turn.ts';
import {
  acceptCard,
  checkpointApproval,
  type ChangedLines,
  type CheckpointCard,
} from './kept-record.ts';
import { runEvents } from './run-events.ts';

export const KEPT_RECORD_TITLE = 'Changes kept';

const KEPT_RECORD_SEQUENCE = 1;
const SHORT_COMMIT = 7;

export type KeptAt = CheckpointPayload['keptAt'];

export interface KeptFacts {
  files: readonly RunChange[];
  level: InvolvementLevel;
  lines: ChangedLines;
  keptAt: KeptAt;
}

export interface KeptRecordDeps {
  db: Queryable;
  cards: Pick<RunCards, 'insertCard'>;
  append: Append;
}

export interface KeptRun {
  runId: string;
  workspaceId: string;
  level: InvolvementLevel;
}

export function keptCard(facts: KeptFacts): CheckpointCard {
  const plain = acceptCard(facts.files, '', null, [], facts.lines);
  return {
    ...plain,
    title: KEPT_RECORD_TITLE,
    payload: { ...plain.payload, keptBy: facts.level, keptAt: facts.keptAt },
  };
}

export function lineTotals(stats: readonly FileStat[]): ChangedLines {
  if (stats.length === 0) return null;
  return {
    added: stats.reduce((sum, file) => sum + file.additions, 0),
    removed: stats.reduce((sum, file) => sum + file.deletions, 0),
  };
}

async function linesSince(root: string, ref: string): Promise<ChangedLines> {
  const diff = await gitDiffSince(root, await liveRunBase(root, ref)).catch(() => null);
  return diff ? lineTotals(diff.stats) : null;
}

async function keptAtIn(root: string): Promise<KeptAt> {
  const [branch, head, uncommitted] = await Promise.all([
    currentBranch(root),
    headCommit(root),
    changedFiles(root).catch(() => null),
  ]);
  const committed = head !== null && uncommitted !== null && uncommitted.length === 0;
  return { branch, commit: committed ? head.slice(0, SHORT_COMMIT) : null };
}

async function recordRunEnd(
  db: Queryable,
  runId: string,
  root: string,
  start: string,
): Promise<void> {
  const end = await takeGitEndSnapshot(root, runId, start).catch(() => null);
  if (end) await saveSnapshotEnd(db, runId, end);
}

async function recordFilesEnd(db: Queryable, runId: string): Promise<void> {
  const ends = [];
  for (const backup of await listBackups(db, runId)) {
    ends.push({ path: backup.path, content: await readIfPresent(backup.path).catch(() => null) });
  }
  await saveBackupEnds(db, runId, ends);
}

async function whereKept(
  db: Queryable,
  run: KeptRun,
): Promise<Pick<KeptFacts, 'lines' | 'keptAt'>> {
  const state = await getSnapshot(db, run.workspaceId, run.runId);
  const snapshot = state?.snapshot;
  if (snapshot?.kind === 'files') await recordFilesEnd(db, run.runId);
  if (!snapshot || snapshot.kind !== 'git' || !snapshot.ref) return { lines: null, keptAt: null };
  await recordRunEnd(db, run.runId, snapshot.root, snapshot.ref);
  const [lines, keptAt] = await Promise.all([
    linesSince(snapshot.root, snapshot.ref),
    keptAtIn(snapshot.root).catch(() => null),
  ]);
  return { lines, keptAt };
}

export async function writeKeptRecord(
  deps: KeptRecordDeps,
  run: KeptRun,
  changes: Pick<RunChanges, 'files'>,
): Promise<void> {
  if (changes.files.length === 0) return;
  const where = await whereKept(deps.db, run);
  const card = keptCard({ files: changes.files, level: run.level, ...where });
  const kept = await deps.cards.insertCard(
    checkpointApproval(run.runId, card, KEPT_RECORD_SEQUENCE),
    { status: 'allowed', decidedBy: 'level', optionId: CHECKPOINT_OPTION.keep },
  );
  await deps.append(runEvents.approvalRequested(kept));
  await deps.append(runEvents.approvalDecided(kept));
}

export async function recordOtherRootEnds(
  db: Queryable,
  workspaceId: string,
  runId: string,
): Promise<void> {
  const state = await listRootSnapshots(db, workspaceId, runId);
  const roots = state?.roots ?? [];
  const primaryFiles = roots.some((root) => root.position === 0 && root.kind === 'files');
  const otherFiles = roots.some((root) => root.position > 0 && root.kind === 'files');
  if (otherFiles && !primaryFiles) await recordFilesEnd(db, runId);
  for (const root of roots) {
    if (root.position === 0 || root.kind !== 'git' || !root.ref) continue;
    const name = `${runId}-${root.position}`;
    const end = await takeGitEndSnapshot(root.root, runId, root.ref, name).catch(() => null);
    if (end) await saveRootSnapshotEnd(db, runId, root.position, end);
  }
}
